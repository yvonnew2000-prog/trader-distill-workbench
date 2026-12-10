"""Claude 调用：流式返回 NDJSON，前端 shim 把它还原成 sample / sample.json 的形状。"""
from __future__ import annotations
import os, json, logging
import anthropic

log = logging.getLogger("workbench.claude")

MODEL = os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")
EFFORT = {"quick": "low", "default": "medium", "complex": "high"}
SYSTEM_JSON = "只输出一个合法的 JSON 值，不要 Markdown 代码块，不要任何解释文字。"

_client: anthropic.Anthropic | None = None


def client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic(max_retries=3)  # 从环境变量 ANTHROPIC_API_KEY 读取
    return _client


def configured() -> bool:
    return bool(os.environ.get("ANTHROPIC_API_KEY"))


def _err_code(e: Exception) -> str:
    if isinstance(e, anthropic.AuthenticationError): return "auth"
    if isinstance(e, anthropic.PermissionDeniedError): return "auth"
    if isinstance(e, anthropic.RateLimitError): return "rate_limited"
    if isinstance(e, (anthropic.RequestTooLargeError,)): return "prompt_too_large"
    if isinstance(e, anthropic.BadRequestError):
        m = str(e).lower()
        if "credit balance" in m or "billing" in m:
            return "billing"
        if "image" in m:
            return "bad_image"
        return "prompt_too_large" if "too long" in m or "too large" in m else "bad_request"
    if isinstance(e, anthropic.OverloadedError): return "overloaded"
    if isinstance(e, anthropic.APIConnectionError): return "network"
    return "unknown"


def stream(prompt: str, images: list[dict], tier: str, as_json: bool):
    """生成器：逐行输出 JSON。images: [{media_type, data(base64)}]"""
    content: list = [{"type": "image", "source": {"type": "base64", "media_type": im["media_type"], "data": im["data"]}} for im in images]
    content.append({"type": "text", "text": prompt})
    kw = dict(model=MODEL, max_tokens=64000, messages=[{"role": "user", "content": content}],
              thinking={"type": "adaptive"}, output_config={"effort": EFFORT.get(tier, "medium")})
    if as_json:
        kw["system"] = SYSTEM_JSON
    try:
        with client().messages.stream(**kw) as s:
            for text in s.text_stream:
                yield json.dumps({"d": text}, ensure_ascii=False) + "\n"
            msg = s.get_final_message()
        if msg.stop_reason == "refusal":
            yield json.dumps({"error": "refused"}) + "\n"; return
        yield json.dumps({"done": True, "truncated": msg.stop_reason == "max_tokens",
                          "usage": {"in": msg.usage.input_tokens, "out": msg.usage.output_tokens}}) + "\n"
    except anthropic.APIError as e:
        log.warning("Claude 调用失败 %s: %s", type(e).__name__, str(e)[:500])
        yield json.dumps({"error": _err_code(e), "detail": str(e)[:300]}, ensure_ascii=False) + "\n"
