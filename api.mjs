import { getStore } from "@netlify/blobs";

const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const SENHA = () => process.env.SENHA || "oszecomeia2026";
const ADM = () => process.env.ADMIN_SENHA || "";
const okS = (r) => r.headers.get("x-senha") === SENHA();
const okA = (r) => ADM() !== "" && r.headers.get("x-admin") === ADM();
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MAX = 5.5 * 1024 * 1024;

async function all(s, p) {
  const { blobs } = await s.list({ prefix: p });
  const r = await Promise.all(blobs.map(async (b) => {
    const d = await s.get(b.key, { type: "json" });
    return d ? { ...d, id: b.key.slice(p.length) } : null;
  }));
  return r.filter(Boolean);
}

async function saveFile(s, f) {
  if (!f || typeof f === "string" || !f.size) return null;
  if (f.size > MAX) throw new Error("Arquivo grande demais (limite de uns 5 MB).");
  const i = newId();
  await s.set("i/" + i, await f.arrayBuffer(), { metadata: { ct: f.type || "application/octet-stream" } });
  return i;
}

export default async (req) => {
  const s = getStore({ name: "terceirao", consistency: "strong" });
  const p = new URL(req.url).pathname.replace(/^\/api\/?/, "");
  const m = req.method;
  try {
    if (m === "GET" && p === "list") {
      const [photos, msgs, future, d] = await Promise.all([
        all(s, "p/"), all(s, "m/"), all(s, "f/"), s.get("drive", { type: "json" }),
      ]);
      return J({ photos, msgs, future, drive: (d && d.url) || "" });
    }
    if (m === "GET" && p.startsWith("img/")) {
      const r = await s.getWithMetadata("i/" + p.slice(4).replace(/[^a-z0-9]/g, ""), { type: "arrayBuffer" });
      if (!r) return new Response("", { status: 404 });
      return new Response(r.data, { headers: { "content-type": (r.metadata && r.metadata.ct) || "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
    }
    if (m === "POST" && p === "admin") return okA(req) ? J({ ok: 1 }) : J({ erro: "Senha de administrador incorreta." }, 401);
    if (m === "POST" && p === "login") return okS(req) ? J({ ok: 1 }) : J({ erro: "Senha incorreta." }, 401);

    if (m === "POST" && ["photo", "msg", "future"].includes(p)) {
      if (!okS(req)) return J({ erro: "Senha incorreta." }, 401);
      const t = Date.now();
      if (p === "msg") {
        const b = await req.json();
        const txt = String(b.m || "").trim().slice(0, 2000);
        if (!txt) return J({ erro: "Mensagem vazia." }, 400);
        await s.setJSON("m/" + newId(), { n: String(b.n || "").slice(0, 60), m: txt, t });
        return J({ ok: 1 });
      }
      const f = await req.formData();
      const file = f.get("file");
      const img = await saveFile(s, file);
      if (p === "photo") {
        if (!img) return J({ erro: "Nenhum arquivo." }, 400);
        await s.setJSON("p/" + newId(), { img, type: String(file.type).startsWith("video") ? "video" : "img", cap: String(f.get("cap") || "").slice(0, 300), t });
      } else {
        const txt = String(f.get("m") || "").trim().slice(0, 2000);
        if (!txt) return J({ erro: "Texto vazio." }, 400);
        await s.setJSON("f/" + newId(), { n: String(f.get("n") || "").slice(0, 60), y: parseInt(f.get("y")) || new Date().getFullYear(), m: txt, img: img || "", t });
      }
      return J({ ok: 1 });
    }

    if (m === "POST" && p === "drive") {
      if (!okA(req)) return J({ erro: "Só o administrador pode mudar o link." }, 403);
      const b = await req.json();
      const url = String(b.url || "").trim();
      if (url && !url.startsWith("https://")) return J({ erro: "O link precisa começar com https://" }, 400);
      await s.setJSON("drive", { url });
      return J({ ok: 1 });
    }

    if (m === "DELETE" && p === "del") {
      if (!okA(req)) return J({ erro: "Só o administrador pode apagar." }, 403);
      const k = new URL(req.url).searchParams.get("k") || "";
      if (!/^[pmf]\/[a-z0-9]+$/.test(k)) return J({ erro: "Item inválido." }, 400);
      const d = await s.get(k, { type: "json" });
      if (d && d.img) await s.delete("i/" + d.img);
      await s.delete(k);
      return J({ ok: 1 });
    }
    return J({ erro: "Não encontrado." }, 404);
  } catch (e) {
    return J({ erro: e.message || "Erro no servidor." }, 500);
  }
};

export const config = { path: "/api/*" };
