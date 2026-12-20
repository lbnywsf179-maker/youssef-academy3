import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { Pool } = pg;
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: false, // Front-end currently uses inline scripts/styles; tighten after migration.
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: "20kb" }));

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false }
    })
  : null;

app.get("/api/health", async (_req, res) => {
  let database = "not-configured";
  if (pool) {
    try { await pool.query("SELECT 1"); database = "connected"; }
    catch { database = "error"; }
  }
  res.json({ ok: true, service: "YOUSSEF ACADEMY", database });
});

const askLimiter = rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: true, legacyHeaders: false });

app.post("/api/ask-go", askLimiter, async (req, res) => {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  const student = req.body?.student || {};
  if (!question) return res.status(400).json({ error: "اكتب سؤالك أولًا." });
  if (question.length > 3000) return res.status(400).json({ error: "السؤال طويل جدًا؛ اختصره من فضلك." });

  // The secret key stays on the server and is never sent to the browser.
  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({ error: "خدمة اسأل جوو لم تُفعّل بعد. أضف مفتاح الخدمة في متغيرات البيئة على Render." });
  }

  try {
    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        instructions: "أنت اسأل جوو، مساعد تعليمي عربي لطلاب YOUSSEF ACADEMY. اشرح ببساطة وبالتدرج، واطلب توضيحًا عند نقص السؤال. لا تدّعِ أنك تعرف محتوى غير مرفق. كن مناسبًا للطلاب، ولا تطلب بيانات شخصية.",
        input: `المرحلة: ${String(student.stage || "").slice(0,100)}\nالمسار: ${String(student.track || "").slice(0,100)}\nسؤال الطالب: ${question}`
      })
    });
    const data = await upstream.json();
    if (!upstream.ok) {
      console.error("AI provider error:", upstream.status);
      return res.status(502).json({ error: "تعذر الحصول على إجابة الآن. حاول مرة أخرى لاحقًا." });
    }
    const answer = (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n").trim();
    if (!answer) return res.status(502).json({ error: "وصل رد غير مكتمل. حاول مرة أخرى." });
    res.json({ answer });
  } catch (error) {
    console.error("Ask Goo error:", error.message);
    res.status(500).json({ error: "حدث خطأ مؤقت في المساعد." });
  }
});

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log(`YOUSSEF ACADEMY listening on ${PORT}`));
