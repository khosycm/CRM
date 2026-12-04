import { google } from 'googleapis';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_FORM_TYPES = ['Daycare', 'TK', 'SD', 'SMP', 'SMA'];

function resolveFolderId(formType, unitTujuan) {
  let folderId = process.env.GOOGLE_DRIVE_FOLDER_ID || '';
  const unit = String(unitTujuan || '').toLowerCase();

  if (formType === 'Daycare') folderId = process.env.FOLDER_DAYCARE || folderId;
  else if (formType === 'TK') folderId = process.env.FOLDER_TK || folderId;
  else if (formType === 'SMP') folderId = process.env.FOLDER_SMP || folderId;
  else if (formType === 'SMA') folderId = process.env.FOLDER_SMA || folderId;
  else if (formType === 'SD') {
    if (unit.includes('makassar')) folderId = process.env.FOLDER_SD_MAKASSAR || folderId;
    else if (unit.includes('bilingual')) folderId = process.env.FOLDER_SD_BILINGUAL || folderId;
    else folderId = process.env.FOLDER_SD_BANDUNG || folderId;
  }

  return folderId;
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

  try {
    let body = req.body;
    if (Buffer.isBuffer(body)) {
      try {
        body = JSON.parse(body.toString('utf8'));
      } catch (bufferParseError) {
        body = {};
      }
    } else if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (parseError) {
        body = {};
      }
    }

    const { formType, unitTujuan, fileName, mimeType, size } = body || {};

    if (!formType || !ALLOWED_FORM_TYPES.includes(formType)) {
      return res.status(400).json({ status: 'error', message: 'Jenis formulir tidak valid.' });
    }

    if (!fileName || !String(fileName).trim()) {
      return res.status(400).json({ status: 'error', message: 'Nama berkas wajib dikirim.' });
    }

    const numericSize = Number(size);
    if (!Number.isFinite(numericSize) || numericSize <= 0) {
      return res.status(400).json({ status: 'error', message: 'Ukuran berkas tidak valid.' });
    }

    if (numericSize > MAX_FILE_SIZE) {
      return res.status(413).json({ status: 'error', message: 'Ukuran berkas melebihi batas 5 MB.' });
    }

    const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const privateKey = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

    if (!clientEmail || !privateKey) {
      return res.status(500).json({
        status: 'error',
        message: 'Kredensial Google belum dikonfigurasi di environment variable.'
      });
    }

    const auth = new google.auth.JWT(
      clientEmail,
      null,
      privateKey,
      ['https://www.googleapis.com/auth/drive']
    );

    const tokenResponse = await auth.getAccessToken();
    const accessToken = typeof tokenResponse === 'string'
      ? tokenResponse
      : tokenResponse && tokenResponse.token;

    if (!accessToken) {
      return res.status(500).json({ status: 'error', message: 'Gagal mendapatkan akses ke Google Drive.' });
    }

    const folderId = resolveFolderId(formType, unitTujuan);
    const metadata = { name: String(fileName).trim() };
    if (folderId) metadata.parents = [folderId];

    const initUrl =
      'https://www.googleapis.com/upload/drive/v3/files' +
      '?uploadType=resumable&supportsAllDrives=true&fields=id,webViewLink,name';

    const initResponse = await fetch(initUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType || 'application/octet-stream',
        'X-Upload-Content-Length': String(numericSize),
      },
      body: JSON.stringify(metadata),
    });

    if (!initResponse.ok) {
      const errorBody = await initResponse.text();
      console.error('Drive upload session failed:', initResponse.status, errorBody);

      let detail = '';
      try {
        const parsed = JSON.parse(errorBody);
        if (parsed && parsed.error && parsed.error.message) {
          detail = ': ' + parsed.error.message;
        }
      } catch (parseError) {
        detail = '';
      }

      return res.status(502).json({
        status: 'error',
        message: 'Gagal menyiapkan upload ke Google Drive (status ' + initResponse.status + ')' + (detail || '.')
      });
    }

    const uploadUrl = initResponse.headers.get('location');
    if (!uploadUrl) {
      return res.status(502).json({ status: 'error', message: 'Google Drive tidak mengembalikan URL upload.' });
    }

    return res.status(200).json({ status: 'success', uploadUrl });
  } catch (err) {
    console.error('Error creating Drive upload session:', err);
    return res.status(500).json({
      status: 'error',
      message: 'Terjadi kesalahan sistem: ' + (err.message || err.toString())
    });
  }
}
