/*
 * GitHub のリポジトリに置いた books.json を読み書きする。
 * 鍵（トークン）はこの端末のブラウザだけに保存し、GitHub 以外には送らない。
 */
const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(cfg, path, options = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      ...options, cache: "no-store", signal: AbortSignal.timeout(30000),
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${cfg.token}`, "X-GitHub-Api-Version": "2022-11-28" },
    });
  } catch {
    throw new GitHubError("GitHub につながりませんでした。", 0);
  }
  if (res.ok) return res.json();
  const text = {
    401: "GitHub の鍵が正しくないか、期限が切れています。",
    403: "この鍵では読み書きできません。Contents の権限が Read and write か確かめてください。",
    404: "リポジトリが見つかりません。名前と、鍵で許可したリポジトリを確かめてください。",
  }[res.status];
  throw new GitHubError(text ?? `GitHub でエラーが起きました（${res.status}）。`, res.status);
}

const repoPath = (c) => `/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}`;
const filePath = (c) => `${repoPath(c)}/contents/books.json`;

const encode = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
};
const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

/** 最新の本棚を読む。ファイルがまだ無ければ空の本棚として返す */
export async function load(cfg) {
  let file;
  try {
    file = await call(cfg, filePath(cfg));
  } catch (e) {
    if (e.status !== 404) throw e;
    await call(cfg, repoPath(cfg)); // リポジトリ自体が無いときは、ここで 404 になる
    return { books: [], sha: undefined };
  }
  // 1MB を超えると中身が省かれるので、別の窓口から読む
  if (!file.content) file = { ...file, content: (await call(cfg, `${repoPath(cfg)}/git/blobs/${file.sha}`)).content };
  let books;
  try { books = JSON.parse(decode(file.content)); } catch { /* 下でまとめて扱う */ }
  if (!Array.isArray(books)) throw new GitHubError("books.json の形が壊れています。GitHub の履歴から戻してください。", -1);
  return { books, sha: file.sha };
}

/** 1冊を1行で書き、GitHub の履歴でどの本が変わったか読めるようにする */
export const serialize = (books) => (books.length ? `[\n${books.map((b) => JSON.stringify(b)).join(",\n")}\n]\n` : "[]\n");

export const save = (cfg, books, sha, message) =>
  call(cfg, filePath(cfg), { method: "PUT", body: JSON.stringify({ message, content: encode(serialize(books)), sha }) });

/** Read a separate generated metadata index. No writes, no books.json changes. */
export async function loadGardenIndex(cfg) {
  let file;
  try { file = await call(cfg, `${repoPath(cfg)}/contents/garden-index.json`); }
  catch(e) { if(e.status===404) return null; throw e; }
  if (!file.content) file = { ...file, content: (await call(cfg,`${repoPath(cfg)}/git/blobs/${file.sha}`)).content };
  try { return JSON.parse(decode(file.content)); }
  catch { throw new GitHubError("読書記録の形式が違います。",-1); }
}
