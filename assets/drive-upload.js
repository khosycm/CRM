/* Upload berkas formulir ke Google Drive lewat potongan kecil.
   Browser mengirim potongan (maks 3 MB) ke API kita, lalu server meneruskan
   ke sesi resumable Google Drive. Body request ke Vercel tetap kecil dan
   Google Drive tidak perlu diakses langsung dari browser. */
(function () {
  "use strict";

  var MAX_FILE_SINGLE = 5 * 1024 * 1024;
  var CHUNK_SIZE = 3 * 1024 * 1024;

  function uploadError(message) {
    var error = new Error(message);
    error.isUploadError = true;
    return error;
  }

  async function readJson(response) {
    var raw = "";
    try {
      raw = await response.text();
    } catch (readError) {
      return null;
    }
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (parseError) {
      return null;
    }
  }

  async function createUploadSession(payload) {
    var response;
    try {
      response = await fetch("/api/drive-upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (networkError) {
      throw uploadError("Tidak dapat menghubungi server untuk menyiapkan upload. Periksa koneksi internet lalu coba lagi.");
    }

    var data = await readJson(response);
    if (!response.ok || !data || data.status !== "success" || !data.uploadUrl) {
      var message = data && data.message
        ? data.message
        : "Gagal menyiapkan upload berkas (status " + response.status + ").";
      throw uploadError(message);
    }

    return data.uploadUrl;
  }

  async function sendChunk(uploadUrl, file, offset, mimeType) {
    var end = Math.min(offset + CHUNK_SIZE, file.size);
    var chunk = file.slice(offset, end);

    var formData = new FormData();
    formData.append("uploadUrl", uploadUrl);
    formData.append("offset", String(offset));
    formData.append("totalSize", String(file.size));
    formData.append("mimeType", mimeType);
    formData.append("chunk", chunk, "chunk.bin");

    var response;
    try {
      response = await fetch("/api/drive-upload-chunk", {
        method: "POST",
        body: formData,
      });
    } catch (networkError) {
      console.error("Chunk upload request failed:", networkError);
      throw uploadError('Upload berkas "' + file.name + '" gagal saat mengirim potongan data. Periksa koneksi internet lalu coba lagi.');
    }

    var data = await readJson(response);
    if (!response.ok || !data) {
      var message = data && data.message
        ? data.message
        : "Gagal mengunggah potongan berkas (status " + response.status + ").";
      throw uploadError(message);
    }

    return data;
  }

  async function uploadInChunks(file, payload) {
    var uploadUrl = await createUploadSession(payload);
    var mimeType = payload.mimeType || file.type || "application/octet-stream";
    var offset = 0;
    var attempts = 0;

    while (attempts < 20) {
      attempts += 1;

      if (offset >= file.size) {
        throw uploadError('Upload berkas "' + file.name + '" belum selesai diproses Google Drive. Coba kirim ulang.');
      }

      var data = await sendChunk(uploadUrl, file, offset, mimeType);

      if (data.status === "complete") {
        if (!data.file || !data.file.id) {
          throw uploadError('Google Drive tidak mengembalikan ID berkas untuk "' + file.name + '".');
        }
        return data.file;
      }

      if (data.status === "incomplete") {
        var nextOffset = Number(data.nextOffset);
        if (!Number.isFinite(nextOffset) || nextOffset <= offset) {
          throw uploadError('Upload berkas "' + file.name + '" terhenti dan tidak bisa dilanjutkan. Coba kirim ulang.');
        }
        offset = nextOffset;
        continue;
      }

      throw uploadError('Status upload tidak dikenal untuk berkas "' + file.name + '".');
    }

    throw uploadError('Upload berkas "' + file.name + '" gagal setelah beberapa percobaan. Coba kirim ulang.');
  }

  window.uploadFormFilesToDrive = async function (form, options) {
    options = options || {};

    var formType = options.formType;
    var unitTujuan = options.unitTujuan || "";
    var leadId = options.leadId || "";
    var onProgress = typeof options.onProgress === "function" ? options.onProgress : function () {};

    var formTypeInput = form.querySelector('[name="formType"]');
    var unitInput = form.querySelector('[name="unitTujuan"]');
    var leadIdInput = form.querySelector('[name="leadId"]');

    if (!formType && formTypeInput) formType = formTypeInput.value;
    if (!unitTujuan && unitInput) unitTujuan = unitInput.value;
    if (!leadId && leadIdInput) leadId = leadIdInput.value;

    var fileInputs = Array.prototype.slice.call(form.querySelectorAll('input[type="file"]'));
    var jobs = [];
    fileInputs.forEach(function (input) {
      if (!input.name) return;
      var file = input.files && input.files[0];
      if (!file) return;
      jobs.push({ input: input, file: file });
    });

    for (var i = 0; i < jobs.length; i++) {
      var job = jobs[i];

      if (job.file.size > MAX_FILE_SINGLE) {
        var sizeMb = (job.file.size / 1048576).toFixed(2);
        throw uploadError('Berkas "' + job.file.name + '" berukuran ' + sizeMb + ' MB, melebihi batas 5 MB per berkas.');
      }

      onProgress(i + 1, jobs.length, job.file.name);

      var fileName = (leadId ? leadId + "_" : "") + job.input.name + "_" + job.file.name;
      job.result = await uploadInChunks(job.file, {
        formType: formType,
        unitTujuan: unitTujuan,
        fileName: fileName,
        mimeType: job.file.type || "application/octet-stream",
        size: job.file.size,
      });
    }

    var source = new FormData(form);
    var payload = new FormData();
    source.forEach(function (value, key) {
      if (typeof value === "string") payload.append(key, value);
    });

    jobs.forEach(function (job) {
      if (!job.result) return;
      payload.append(job.input.name + "__id", job.result.id);
      payload.append(job.input.name + "__link", job.result.link);
    });

    return payload;
  };
})();
