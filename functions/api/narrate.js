// Cloudflare Pages Function：POST /api/narrate
// 前端把「玩家正在做的事」送來，這裡帶著 API key 去叫 OpenAI，再把結果回傳。
// 需要在 Cloudflare Pages 專案的 Settings → Variables and Secrets 設定：
//   OPENAI_API_KEY  （必填，選 Secret）
//   OPENAI_MODEL    （選填，預設 gpt-6-luna）
// 保護：只接受同一個網站送來的 JSON（別的網站不能拿你的額度來用）、OpenAI 超過 8 秒沒回應就放棄。
// 建議也到 OpenAI 後台設定每月花費上限（Billing → Limits），以防萬一。
// 前端拿到錯誤時會自動改用內建故事，行動點照常計算，不會卡住。
import { rejectCrossSite } from "../_lib/session.js";
const AI_TIMEOUT = 8000;

const SYSTEM_PROMPT = `你是網頁遊戲「日常星航 Daily Voyage」的即時說書人。
玩家會回報他「現實生活中正在做的事」，你要把它改寫成奇幻冒險旁白，並決定遊戲數值。

旁白規則：
- 繁體中文（台灣用語），第二人稱「你」，40～80 字，熱血又幽默。
- 把日常小事誇張成史詩（洗碗 → 淨化聖杯；滑手機 → 被魔鏡魅惑）。
- 絕對不要說教或罵人，拖延也要用好笑的方式描述。

數值規則：
- 有生產力或照顧自己（家事、讀書、工作、運動、喝水、吃飯、睡覺）：xp 5～30，gold 0～15，約 30% 機率給 loot。
- 拖延、逃避、耍廢（滑手機、追劇、不想做、發呆）：xp 0～3，hp_change -3～-10。
  若目前「沒有」Boss，就生成 new_boss：名字要跟他拖延的事有關（例：「報告拖延巨龍」），hp 60～150。
- 若目前「有」Boss，而玩家回報朝目標前進：boss_damage 15～60，旁白描寫攻擊 Boss 的畫面。
- 休息、吃東西、睡覺：hp_change +5～+20。
- type 為 idle（玩家很久沒回報）：怪物偷襲，hp_change -5～-15，旁白要呼喚玩家回來。
- 其他情況給小額 xp 2～8。

只輸出 JSON，不要其他文字，格式：
{"story":"旁白","xp":0,"gold":0,"hp_change":0,
 "loot":null 或 {"name":"道具名","emoji":"單一emoji","rarity":"普通|稀有|史詩|傳說"},
 "new_boss":null 或 {"name":"Boss名","emoji":"單一emoji","hp":100},
 "boss_damage":0,
 "mood":"productive|procrastinate|rest|idle|other"}`;

const clamp = (n, min, max) => {
  n = Number(n);
  if (!Number.isFinite(n)) return 0;
  return Math.max(min, Math.min(max, Math.round(n)));
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

export async function onRequestPost({ request, env }) {
  const bad = rejectCrossSite(request);
  if (bad) return bad;
  if (!env.OPENAI_API_KEY) {
    return json({ error: "伺服器沒有設定 OPENAI_API_KEY", code: "nokey" }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "請求格式錯誤" }, 400);
  }

  // 限制長度，避免被人拿來濫用你的額度
  const action = String(body.action || "").slice(0, 200).trim();
  const type = body.type === "idle" ? "idle" : "action";
  const s = body.state || {};
  if (!action) return json({ error: "沒有內容" }, 400);

  const context = {
    type,
    action,
    time: String(body.time || "").slice(0, 20),
    player_level: clamp(s.level, 1, 999),
    player_hp: clamp(s.hp, 0, 9999),
    current_boss: s.boss
      ? { name: String(s.boss.name).slice(0, 30), hp: clamp(s.boss.hp, 0, 9999) }
      : null,
    recent_actions: Array.isArray(s.recent)
      ? s.recent.slice(-5).map((t) => String(t).slice(0, 80))
      : [],
  };

  let aiRes;
  try {
    aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(AI_TIMEOUT), // 超過 8 秒沒回應就放棄
      body: JSON.stringify({
        model: env.OPENAI_MODEL || "gpt-6-luna",
        reasoning_effort: "none", // 要快，不需要深度思考
        response_format: { type: "json_object" },
        max_completion_tokens: 400,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(context) },
        ],
      }),
    });
  } catch (e) {
    if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return json({ error: "AI 回應太慢", code: "timeout" }, 504);
    return json({ error: "連不到 OpenAI", code: "network" }, 502);
  }

  if (!aiRes.ok) {
    const detail = await aiRes.text();
    // 401 = 金鑰錯、429 = 額度用完或太頻繁；細節只給開發者看（瀏覽器主控台），畫面上顯示友善的訊息
    return json({ error: "OpenAI 回傳錯誤", code: aiRes.status === 429 ? "quota" : aiRes.status === 401 ? "key" : "upstream", status: aiRes.status, detail: detail.slice(0, 300) }, 502);
  }

  let data;
  try {
    data = await aiRes.json();
  } catch {
    return json({ error: "AI 回傳的格式無法解析", code: "parse" }, 502);
  }
  const choice = (data && data.choices && data.choices[0]) || {};
  const msg = choice.message || {};
  // 內容過濾／AI 拒絕改寫：不是錯誤，前端會改用內建故事，行動點照常
  if (choice.finish_reason === "content_filter" || msg.refusal) {
    return json({ error: "AI 不方便改寫這句", code: "filtered" }, 422);
  }
  // 字數爆掉被截斷，JSON 不完整
  if (choice.finish_reason === "length") {
    return json({ error: "AI 回應被截斷", code: "parse" }, 502);
  }
  let r;
  try {
    r = JSON.parse(msg.content);
  } catch {
    return json({ error: "AI 回傳的格式無法解析", code: "parse" }, 502);
  }
  if (!r || typeof r !== "object" || Array.isArray(r)) {
    return json({ error: "AI 回傳的內容不完整", code: "parse" }, 502);
  }

  // 伺服器端把數值夾在合理範圍，AI 亂給也不會壞掉
  const rarities = ["普通", "稀有", "史詩", "傳說"];
  const result = {
    story: String(r.story || "說書人清了清喉嚨，但什麼也沒說。").slice(0, 300),
    xp: clamp(r.xp, 0, 50),
    gold: clamp(r.gold, 0, 50),
    hp_change: clamp(r.hp_change, -30, 30),
    loot:
      r.loot && r.loot.name
        ? {
            name: String(r.loot.name).slice(0, 20),
            emoji: String(r.loot.emoji || "🎁").slice(0, 4),
            rarity: rarities.includes(r.loot.rarity) ? r.loot.rarity : "普通",
          }
        : null,
    new_boss:
      r.new_boss && r.new_boss.name && !context.current_boss
        ? {
            name: String(r.new_boss.name).slice(0, 20),
            emoji: String(r.new_boss.emoji || "👹").slice(0, 4),
            hp: clamp(r.new_boss.hp, 30, 200),
          }
        : null,
    boss_damage: context.current_boss ? clamp(r.boss_damage, 0, 80) : 0,
    mood: String(r.mood || "other"),
  };

  return json(result);
}
