import formidable from 'formidable';
import fs from 'fs';

// Let formidable consume the multipart body directly.
export const config = {
  api: {
    bodyParser: false,
  },
};

function isGoogleUploadUrl(value) {
  try {
    const url = new URL(value);
    const isGoogleHost =
      url.hostname === 'googleapis.com' || url.hostname.endsWith('.googleapis.com');
    return (
      url.protocol === 'https:' &&
      isGoogleHost &&
      url.pathname.startsWith('/upload/drive/v3/files') &&
      Boolean(url.searchParams.get('upload_id'))
    );
  } catch (e) {
    return false;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
  }

  const form = formidable({
    multiples: false,
    maxFileSize: 4 * 1024 * 1024,
    maxTotalFileSize: 4 * 1024 * 1024,
  });

  form.parse(req, async (err, fields, files) => {
    if (err) {
      if (err.code === 1009 || err.code === 1016) {
        return res.status(413).json({ status: 'error', message: 'Potongan berkas melebihi batas yang diizinkan.' });
      }
      console.error('Chunk form parse error:', err);
      return res.status(400).json({ status: 'error', message: 'Gagal membaca potongan berkas: ' + (err.message || err.toString()) });
    }

    try {
      const clean = {};
      for (const key in fields) {
        clean[key] = Array.isArray(fields[key]) ? fields[key][0] : fields[key];
      }

      const uploadUrl = String(clean.uploadUrl || '').trim();
      const offset = Number(clean.offset);
      const totalSize = Number(clean.totalSize);
      const mimeType = String(clean.mimeType || 'application/octet-stream');

      if (!isGoogleUploadUrl(uploadUrl)) {
        return res.status(400).json({ status: 'error', message: 'URL sesi upload Google Drive tidak valid.' });
      }

      if (!Number.isFinite(offset) || offset < 0 || !Number.isFinite(totalSize) || totalSize <= 0) {
        return res.status(400).json({ status: 'error', message: 'Posisi atau ukuran berkas tidak valid.' });
      }

      const fileObj = Array.isArray(files.chunk) ? files.chunk[0] : files.chunk;
      if (!fileObj) {
        return res.status(400).json({ status: 'error', message: 'Potongan berkas tidak ditemukan.' });
      }

      const buffer = await fs.promises.readFile(fileObj.filepath);
      if (buffer.length === 0) {
        return res.status(400).json({ status: 'error', message: 'Potongan berkas kosong.' });
      }

      if (offset + buffer.length > totalSize) {
        return res.status(400).json({ status: 'error', message: 'Ukuran potongan berkas tidak sesuai dengan ukuran total.' });
      }

      const end = offset + buffer.length - 1;

      const googleResponse = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mimeType,
          'Content-Range': `bytes ${offset}-${end}/${totalSize}`,
        },
        body: buffer,
      });

      if (googleResponse.status === 308) {
        const range = googleResponse.headers.get('range');
        const match = range ? range.match(/(\d+)\s*$/) : null;
        if (!match) {
          return res.status(502).json({ status: 'error', message: 'Google Drive tidak mengembalikan posisi upload berikutnya.' });
        }

        const nextOffset = parseInt(match[1], 10) + 1;

        if (offset + buffer.length >= totalSize) {
          // All bytes have been sent. Ask Google for the final file metadata.
          const statusResponse = await fetch(uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Range': `bytes */${totalSize}` },
          });

          const statusRaw = await statusResponse.text();
          let statusData = null;
          if (statusRaw) {
            try {
              statusData = JSON.parse(statusRaw);
            } catch (statusParseError) {
              statusData = null;
            }
          }

          if (statusResponse.ok && statusData && statusData.id) {
            const finalId = String(statusData.id);
            const finalLink = statusData.webViewLink ? String(statusData.webViewLink) : '';
            return res.status(200).json({
              status: 'complete',
              file: {
                id: finalId,
                link: finalLink || `https://drive.google.com/file/d/${finalId}/view`,
              },
            });
          }

          return res.status(502).json({ status: 'error', message: 'Google Drive belum menyelesaikan upload berkas.' });
        }

        return res.status(200).json({
          status: 'incomplete',
          nextOffset: nextOffset,
        });
      }

      const raw = await googleResponse.text();
      let data = null;
      if (raw) {
        try {
          data = JSON.parse(raw);
        } catch (parseError) {
          data = null;
        }
      }

      if (!googleResponse.ok) {
        const detail = data && data.error && data.error.message ? ': ' + data.error.message : '.';
        return res.status(502).json({
          status: 'error',
          message: 'Google Drive menolak potongan berkas (status ' + googleResponse.status + ')' + detail,
        });
      }

      const id = data && data.id ? String(data.id) : '';
      const link = data && data.webViewLink ? String(data.webViewLink) : '';

      if (!id) {
        return res.status(502).json({ status: 'error', message: 'Google Drive tidak mengembalikan ID berkas.' });
      }

      return res.status(200).json({
        status: 'complete',
        file: {
          id: id,
          link: link || `https://drive.google.com/file/d/${id}/view`,
        },
      });
    } catch (err) {
      console.error('Chunk upload error:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Gagal meneruskan potongan berkas ke Google Drive: ' + (err.message || err.toString()),
      });
    }
  });
}
