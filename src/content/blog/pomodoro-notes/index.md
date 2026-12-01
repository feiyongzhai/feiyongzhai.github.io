---
title: 番茄时钟：一个 HTML 文件里的专注计时器
description: 没有框架、没有构建，只有环形进度、三套配色和几个键盘快捷键。记录一下这个实验里值得说的几个实现选择。
date: 2026-11-24
tags: [CSS, 原生 JS, 实验]
cover: ./assets/cover.jpg
coverAlt: 番茄时钟的专注界面，橙红色环形进度与 25:00 倒计时
---

实验室里最常被我自己打开的一个页面。需求简单到近乎粗暴：**25 分钟专注，5 分钟短休息，四轮之后 15 分钟长休息**。剩下的全是手感问题。

想看效果可以直接开：[番茄时钟](/lab/pomodoro/)。

## 进度环没有用 Canvas

第一反应是 Canvas 画弧，但最后用了最朴素的办法——一个 SVG 圆，靠 `stroke-dashoffset` 推进：

```css
.ring__progress {
  stroke-dasharray: var(--circumference);
  stroke-dashoffset: calc(var(--circumference) * (1 - var(--progress)));
  transition: stroke-dashoffset 0.9s linear;
}
```

好处是：不需要每帧重绘、能吃到 CSS 过渡、改颜色只要改一个变量。倒计时本来就一秒一跳，用 `requestAnimationFrame` 反而浪费。

每 100ms 更新一次 `--progress`，视觉上是平滑的；而数字只在整秒变化时才重排文本。这样可以避免整页每秒重排两次。

## 状态机只有四个状态

```js
const MODES = {
  focus:  { minutes: 25, next: 'short' },
  short:  { minutes: 5,  next: 'focus' },
  long:  { minutes: 15, next: 'focus' },
};
```

「第几轮」单独一个计数器，到第四轮时把 `short` 换成 `long`。所有界面变化都从这一个状态推导——标题、配色、按钮文案、圆环颜色，没有第二份真相。

## 键盘优先

番茄钟是那种「手不想离开键盘」的工具，所以空格开始/暂停是必须的：

| 按键 | 行为 |
| --- | --- |
| `空格` | 开始 / 暂停 |
| `R` | 重置当前阶段 |
| `S` | 跳过，直接进入下一阶段 |
| `1` `2` `3` | 切换专注 / 短休息 / 长休息 |

实现上要注意两件事：焦点在输入框里时不能抢按键；`preventDefault` 要拦掉空格滚动页面的默认行为。

## 三套配色，一套变量

专注是橙红、短休息是薄荷绿、长休息是蓝紫。没有写三份样式，而是把强调色抽成变量，切换模式时改 `body` 上的 `data-mode`：

```css
body[data-mode='short'] { --accent: #58d3b0; }
body[data-mode='long']  { --accent: #8e9dff; }
```

圆环、按钮、光晕、进度点全部跟着 `--accent` 走。加第四种模式大概只要三行。

## 一些小的取舍

- **不做通知**。浏览器通知要权限，权限一弹窗，仪式感就没了。用标签页标题闪烁代替。
- **不做统计**。只在本地记「今日几个番茄」，多了就变成 KPI 了。
- **不做 PWA**。离线可用当然好，但为了它要维护 service worker 和缓存策略，不划算。

整个文件 48KB，没有一行依赖。想改配色就改变量，想改时长就改 `MODES` 里的数字，保存刷新即可。

这大概就是「前端实验」最舒服的形态：**够小，能在一小时内从头读到尾**。
