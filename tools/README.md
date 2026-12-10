`web/index.html` 由 artifact 版页面生成：

```bash
python tools/build.py tools/artifact-index.html web/index.html
```

`bt-view.js` 是第 7 步回测界面，会被插入页面脚本中。改界面时改 `artifact-index.html` 或 `bt-view.js`，再重新生成。
