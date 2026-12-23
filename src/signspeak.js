// The Sign-Speak API, as documented at https://docs.sign-speak.com
//   POST   /v1/files                     upload the video ("purpose" before "file")
//   GET    /v1/files/{id}                wait until it is "ready"
//   POST   /v1/sign/translations         start the job with iris.5.glance
//   GET    /v1/sign/translations/{id}    poll until it finishes
//   DELETE /v1/files/{id}                remove our upload afterwards
// We never send the care instructions as the API's "hint": that could nudge the
// translation towards the right answer and hide a real misunderstanding.
import { openAsBlob } from 'node:fs';
import { randomUUID } from 'node:crypto';

const MESSAGES = {
  missing_api_key: 'Sign-Speak did not accept this server’s API key. Check the key in the server settings.',
  insufficient_credits: 'The Sign-Speak account has no credits left.',
  account_suspended: 'The Sign-Speak account is suspended.',
  quota_exceeded: 'The Sign-Speak quota is used up.',
  rate_limited: 'Sign-Speak is busy right now. Wait a minute, then try again.',
  overloaded: 'Sign-Speak is busy right now. Wait a minute, then try again.',
  unsupported_media: 'Sign-Speak could not read this video. Ask the patient to record it again.',
  processing_failed: 'Sign-Speak could not translate this video. Ask the patient to sign again, with hands and face in view.',
};
MESSAGES.invalid_api_key = MESSAGES.wrong_key_type = MESSAGES.missing_api_key;

const problem = (error, status = '') => Object.assign(
  new Error(`Sign-Speak ${status} ${error?.code ?? 'error'}: ${error?.message ?? 'no details'}`),
  { code: error?.code, userMessage: MESSAGES[error?.code] ?? 'Sign-Speak could not finish the translation. Try again.' });

export function createTranslator({ apiKey, baseUrl = 'https://api.sign-speak.com/v1', model = 'iris.5.glance', waitMs = 1500, readyTimeoutMs = 120_000 }) {
  const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

  /** Retries network errors, 429 rate_limited, 500 and 503, as the docs advise. */
  async function request(method, path, { headers, body } = {}) {
    for (let attempt = 0; ; attempt++) {
      let res;
      let data;
      try {
        res = await fetch(baseUrl + path, {
          method, headers: { Authorization: `Bearer ${apiKey}`, ...headers }, body: typeof body === 'function' ? await body() : body, signal: AbortSignal.timeout(120_000),
        });
        data = await res.json().catch(() => ({}));
      } catch (err) {
        if (attempt < 3) { await sleep(waitMs * 2 ** attempt); continue; }
        throw Object.assign(new Error(`Sign-Speak unreachable: ${err.message}`), { userMessage: 'Sign-Speak could not be reached. Try again.' });
      }
      if (res.ok) return data;
      const again = data.error?.code === 'rate_limited' || res.status === 500 || res.status === 503;
      if (!again || attempt >= 3) throw problem(data.error, res.status);
      await sleep(Math.min(30_000, Math.max(waitMs * 2 ** attempt, 1000 * (Number(res.headers.get('retry-after')) || 0))));
    }
  }

  return {
    configured: Boolean(apiKey),
    model,
    maxBytes: 100 * 1024 * 1024,
    maxSeconds: 120,
    accept: ['video/mp4', 'video/webm', 'video/quicktime'],

    async submit({ path, type }) {
      const file = await request('POST', '/files', {
        body: async () => {
          const form = new FormData();
          form.append('purpose', 'input'); // must come before the file
          form.append('file', await openAsBlob(path, { type }), `signback.${type === 'video/quicktime' ? 'mov' : type.split('/')[1]}`);
          return form;
        },
      });
      try {
        const deadline = Date.now() + readyTimeoutMs;
        for (let f = file; f.status !== 'ready'; f = await request('GET', `/files/${file.id}`)) {
          if (f.status === 'rejected') throw problem({ code: 'unsupported_media', message: f.error?.message });
          if (Date.now() > deadline) throw problem({ message: 'file never became ready' });
          await sleep(waitMs);
        }
        const job = await request('POST', '/sign/translations', {
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
          body: JSON.stringify({ model, input: { file_id: file.id }, response_format: 'json' }),
        });
        return { jobId: job.id, fileId: file.id };
      } catch (err) {
        await this.forget(file.id);
        throw err;
      }
    },

    async check(jobId) {
      const job = await request('GET', `/sign/translations/${encodeURIComponent(jobId)}`);
      if (job.status === 'failed' || job.status === 'canceled') throw problem(job.error ?? { message: job.status });
      if (job.status !== 'completed') return { status: job.status === 'queued' ? 'queued' : 'processing' };
      return {
        status: 'completed',
        translation: {
          model: job.model,
          text: job.text ?? '',
          confidence: typeof job.confidence === 'number' ? job.confidence : null, // one score for the whole video
          segments: (job.segments ?? []).map(({ start, end, text }) => ({ start, end, text })),
        },
      };
    },

    /** Deletes our upload. A failure here must not lose a good translation. */
    async forget(fileId) {
      await request('DELETE', `/files/${encodeURIComponent(fileId)}`).catch((err) => console.error(`could not delete ${fileId}: ${err.message}`));
    },
  };
}
