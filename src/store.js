// Visits live in one JSON file plus a folder of videos. That is enough for a
// prototype on a single server, and makes "delete everything" easy to trust.
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

export const newId = () => randomBytes(16).toString('base64url');

export class Store {
  constructor(dir) {
    this.dir = path.resolve(dir);
    this.videos = path.join(this.dir, 'videos');
    this.file = path.join(this.dir, 'visits.json');
    mkdirSync(this.videos, { recursive: true });
    try {
      this.visits = new Map(JSON.parse(readFileSync(this.file, 'utf8')).map((v) => [v.id, v]));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err; // never overwrite a file we couldn't read
      this.visits = new Map();
    }
  }

  save() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify([...this.visits.values()]));
    renameSync(tmp, this.file);
  }

  add(visit) { this.visits.set(visit.id, visit); this.save(); return visit; }
  get(id) { return this.visits.get(id); }
  byPatient(token) { return [...this.visits.values()].find((v) => v.patientToken === token); }
  videoPath(name) { return path.join(this.videos, path.basename(name)); }

  removeVideo(visit) {
    if (visit.video && !visit.video.demo) rmSync(this.videoPath(visit.video.file), { force: true });
    visit.video = null;
  }

  remove(visit) { this.removeVideo(visit); this.visits.delete(visit.id); this.save(); }

  purge(maxAgeMs, now = Date.now()) {
    for (const v of [...this.visits.values()]) if (now - Date.parse(v.createdAt) > maxAgeMs) this.remove(v);
  }
}
