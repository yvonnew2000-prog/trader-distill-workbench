"""把 artifact 版 index.html 组装成后端版 web/index.html。"""
import sys, pathlib
src = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
bt = pathlib.Path(__file__).with_name("bt-view.js").read_text(encoding="utf-8")
def rep(s, a, b, n=1):
    assert s.count(a) == n, (a[:60], s.count(a))
    return s.replace(a, b)
s = src
s = rep(s, "<script>\n{\n/* ---------- 常量", '<script src="/shim.js"></script>\n<script>\n{\n/* ---------- 常量')
s = rep(s, "{n:'7–10',key:'later',label:'回测与 Vault（未接入）'}", "{n:'7–10',key:'later',label:window.WB_BACKEND?'回测':'回测与 Vault（未接入）'}")
s = rep(s, "function vLater(){", bt + "\nfunction vLater(){ if(window.WB_BACKEND) return vBacktest(); return vLaterStatic(); }\nfunction vLaterStatic(){")
s = rep(s, "cancelled:'已停止。'}", "cancelled:'已停止。',no_key:'服务器还没有配置 ANTHROPIC_API_KEY，请在部署平台的环境变量里设置后重启。',auth:'服务器上的 Anthropic API Key 无效或没有权限，请检查环境变量 ANTHROPIC_API_KEY。',overloaded:'Claude 暂时繁忙，稍后点“继续”重试。',network:'服务器连不上 Claude，稍后重试。',unavailable:'连不上工作台后端，检查网络后重试。',bad_image:'有图片格式不支持（只支持 png / jpg / webp / gif）。'}")
pathlib.Path(sys.argv[2]).write_text(s, encoding="utf-8")
print("ok", len(s))
