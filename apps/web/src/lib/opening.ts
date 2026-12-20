// 开场揭幕的跨组件信号站：
// OpeningCurtain 掀幕的瞬间调用 markRevealed(true)，首页（SandboxStudio）订阅后
// 才开始播放自己的入场动画，实现「幕布掀起 → 狮子走入」的无缝交接。
//
// markRevealed(fromCurtain) 区分两种入场：
//   true  = 刚播完扉页幕布 → 首页播「衔接版」：整页落定，只补扉页上没有的元素
//   false = 没播幕布（二次访问 / ?intro=0 / 减弱动效）→ 首页播「独立完整版」入场

type Listener = () => void;

let revealed = false;
let viaCurtain = false;
const listeners = new Set<Listener>();

export function markRevealed(fromCurtain = false) {
  // 第一次调用生效（幕布掀起 = true，或无幕布时的放行 = false）；
  // 之后组件生命周期里的重复调用一律忽略，不覆盖已定的入场方式。
  if (revealed) return;
  viaCurtain = fromCurtain;
  revealed = true;
  listeners.forEach((l) => l());
  listeners.clear();
}

export function onRevealed(listener: Listener): () => void {
  if (revealed) {
    listener();
    return () => {};
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** true = 入场紧接着扉页幕布，首页应播衔接版；false = 首页独立完整入场。 */
export function revealedFromCurtain(): boolean {
  return viaCurtain;
}
