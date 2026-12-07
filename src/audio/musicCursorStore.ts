import type { MusicalProject } from '../music/musicCursor';

function openProjects(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('echo-flute-flow:music-cursor', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects', { keyPath: 'source.id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadMusicalProjects(): Promise<MusicalProject[]> {
  const db = await openProjects();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('projects').objectStore('projects').getAll();
      request.onsuccess = () => resolve((request.result as MusicalProject[]).sort((a, b) => b.updatedAt - a.updatedAt));
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveMusicalProject(project: MusicalProject) {
  const db = await openProjects();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('projects', 'readwrite');
      transaction.objectStore('projects').put(project);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
