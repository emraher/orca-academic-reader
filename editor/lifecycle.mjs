import { validateDocument } from './host.mjs';

// Parse before swapping; retain the readable document on a failed external write.
// Adapted from Presentation Viewer's lifecycle with independently cancellable PDF tasks.
export class DocumentLoader {
  #version = -1;
  #generation = 0;
  #pending = null;
  #active = null;
  #disposed = false;
  #destroying = new WeakMap();
  #cleanups = new Set();

  constructor({ createTask, commit, prepare, onLoading = () => {}, onError = () => {} }) {
    Object.assign(this, { createTask, commit, prepare, onLoading, onError });
  }

  #destroy(task) {
    if (!task) return Promise.resolve();
    if (!this.#destroying.has(task)) {
      const destroyed = Promise.resolve().then(() => task.destroy()).catch(() => {});
      this.#destroying.set(task, destroyed);
      this.#cleanups.add(destroyed);
      void destroyed.then(() => this.#cleanups.delete(destroyed));
    }
    return this.#destroying.get(task);
  }

  async replace(snapshot) {
    if (this.#disposed) return;
    if (Number.isSafeInteger(snapshot?.version) && snapshot.version <= this.#version) return;
    const token = ++this.#generation;
    const staleTask = this.#pending;
    this.#pending = null;
    void this.#destroy(staleTask);
    let task;
    try {
      if (Number.isSafeInteger(snapshot?.version) && snapshot.version >= 0) this.#version = snapshot.version;
      validateDocument(snapshot);
      this.onLoading(Boolean(this.#active));
      task = this.createTask(snapshot);
      this.#pending = task;
      const [doc, prepared] = await Promise.all([task.promise, this.prepare?.(snapshot)]);
      await doc.getPage(1);
      if (token !== this.#generation || this.#disposed) return;
      const previous = this.#active;
      this.commit(doc, snapshot, prepared);
      this.#active = task;
      this.#pending = null;
      void this.#destroy(previous);
    } catch (error) {
      if (token === this.#generation && !this.#disposed) this.onError(error, Boolean(this.#active));
    } finally {
      if (this.#pending === task) this.#pending = null;
      if (task !== this.#active) await this.#destroy(task);
    }
  }

  async dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    ++this.#generation;
    const tasks = [this.#pending, this.#active];
    this.#pending = this.#active = null;
    await Promise.all(tasks.map(task => this.#destroy(task)));
    await Promise.all(this.#cleanups);
  }
}
