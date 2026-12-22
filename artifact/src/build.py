"""把 src/ 里的源码拼成可发布的 artifact/index.html。
用法：python3 artifact/src/build.py
- src/app.html：主程序（第 1–6 步，已内嵌 hl.js 的内容，位于 HL_SHARED_START/END 之间）
- src/engine.js：回测引擎，作为独立 <script> 插在主脚本前
- src/view.js：第 7 步回测页面
"""
import pathlib, re
here = pathlib.Path(__file__).resolve().parent
src = (here / 'app.html').read_text(encoding='utf-8')
hl = (here / 'hl.js').read_text(encoding='utf-8').replace("if(typeof module!=='undefined') module.exports=HL;\n", "")
eng = (here / 'engine.js').read_text(encoding='utf-8').replace("if(typeof module!=='undefined') module.exports=BT;\n", "")
view = (here / 'view.js').read_text(encoding='utf-8')
prod = (here / 'product.js').read_text(encoding='utf-8').replace("if(typeof module!=='undefined') module.exports=PRODUCT;\n", "")
lab = (here / 'lab.js').read_text(encoding='utf-8')
view = prod + '\n' + view + '\n' + lab
s = src
def rep(a, b):
    global s
    assert s.count(a) == 1, (a[:60], s.count(a)); s = s.replace(a, b)
# 用 src/hl.js 覆盖 app.html 里内嵌的 HL 模块，保证两边一致
s = re.sub(r'/\* HL_SHARED_START \*/.*?/\* HL_SHARED_END \*/', lambda m: hl.strip() if hl.strip().startswith('/* HL_SHARED_START */') else '/* HL_SHARED_START */\n' + hl.strip() + '\n/* HL_SHARED_END */', s, count=1, flags=re.S)
rep("<script>\n{\n/* ---------- 常量", "<script>\n" + eng + "</script>\n<script>\n{\n/* ---------- 常量")
rep("{n:'7–10',key:'later',label:'回测与 Vault（未接入）'}", "{n:'7–10',key:'later',label:'回测'}")
rep("function vLater(){", view + "\nfunction vLater(){ return vBacktest(); }\nfunction vLaterStatic(){")
out = here.parent / 'index.html'
out.write_text(s, encoding='utf-8'); print('ok', out, len(s))
