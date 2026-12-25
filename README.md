# 停電夜

在漆黑的學校裡醒來，找齊保險絲，恢復電力，從大門逃出去。第一人稱 3D 恐怖遊戲，在瀏覽器裡玩。

遊戲還在製作中：三層樓和會走樓梯的怪物已經完成，房間布置和難度還會調整。

## 操作

需要鍵盤和滑鼠，建議戴耳機。

| 按鍵 | 動作 |
|---|---|
| WASD | 移動 |
| 滑鼠 | 轉視角 |
| Shift | 奔跑（很吵） |
| E | 互動、躲進櫃子 |
| F | 手電筒 |
| Esc | 暫停 |

## 在自己的電腦上執行

需要 [Node.js](https://nodejs.org/) 24。

```
npm install
npm run dev
```

然後打開 http://localhost:5180 。

- `node --test "tests/*.test.js"`：執行測試
- `npm run models`：用 Blender 重新產生模型

使用 [Three.js](https://threejs.org/) 和 [Blender](https://www.blender.org/) 製作。
