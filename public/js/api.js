async function req(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const { error } = await res.json().catch(() => ({}));
    throw new Error(error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  getConfig:   ()                          => req('GET',    '/api/config'),
  setupConfig: (salt, verifier, verifierIv) => req('POST',   '/api/config',        { salt, verifier, verifierIv }),
  getEntries:  ()                          => req('GET',    '/api/entries'),
  createEntry: (id, iv, ciphertext)        => req('POST',   '/api/entries',        { id, iv, ciphertext }),
  updateEntry: (id, iv, ciphertext)        => req('PUT',    `/api/entries/${id}`,  { iv, ciphertext }),
  deleteEntry: (id)                        => req('DELETE', `/api/entries/${id}`),
};
