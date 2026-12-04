/* Upload berkas formulir langsung ke Google Drive dari browser.
   Server hanya membuat sesi upload, sehingga body request ke Vercel tetap
   kecil dan tidak terkena limit 4.5 MB. */
(function () {
  "use strict";

  var MAX_FILE_SINGLE = 5 * 1024 * 1024;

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

  async function uploadOne(file, payload) {
    var uploadUrl = await createUploadSession(payload);
    var contentType = file.type || "application/octet-stream";
    var offset = 0;
    var attempts = 0;

    while (attempts < 5) {
      attempts += 1;

      var chunk = offset === 0 ? file : file.slice(offset);
      var end = offset + chunk.size;
      var response;

      try {
        response = await fetch(uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Type": contentType,
            "Content-Range": "bytes " + offset + "-" + (end - 1) + "/" + file.size,
            "X-Upload-Content-Type": contentType,
          },
          body: chunk,
        });
      } catch (networkError) {
        throw uploadError('Upload berkas "' + file.name + '" gagal. Periksa koneksi internet lalu coba lagi.');
      }

      if (response.status === 308) {
        var range = response.headers.get("Range");
        var match = range ? range.match(/(\d+)\s*$/) : null;
        var nextOffset = match ? parseInt(match[1], 10) + 1 : 0;
        if (!match || nextOffset <= offset) {
          throw uploadError('Upload berkas "' + file.name + '" terhenti dan tidak bisa dilanjutkan. Coba kirim ulang.');
        }
        offset = nextOffset;
        continue;
      }

      var data = await readJson(response);
      if (!response.ok) {
        var detail = data && data.error && data.error.message ? ": " + data.error.message : ".";
        throw uploadError('Upload berkas "' + file.name + '" gagal (status ' + response.status + ')' + detail);
      }

      var id = data && data.id ? String(data.id) : "";
      var link = data && data.webViewLink ? String(data.webViewLink) : "";
      if (!id) {
        throw uploadError('Google Drive tidak mengembalikan ID berkas untuk "' + file.name + '".');
      }

      return { id: id, link: link || "https://drive.google.com/file/d/" + id + "/view" };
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
      job.result = await uploadOne(job.file, {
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
