import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

const VERT = ['怪獣酒場', 'ホテル月', 'カラオケ', 'ラーメン', '電脳街', '深夜食堂', '龍の湯', 'ネオン薬'];
const NEON = ['#ff2d7a', '#22e4ff', '#ffb52e', '#ff4a2e', '#8d5bff', '#ff2d7a', '#2effc0', '#22e4ff'];
const FONT = '"Yu Gothic","Hiragino Sans","Noto Sans JP","Meiryo","IPAGothic",sans-serif';

/** 2048² atlas: eight 1:4 vertical signs on top, eight square billboards below. */
export function makeSignAtlas(anisotropy: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 2048, 2048);
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  VERT.forEach((text, i) => {
    const x = i * 256, col = NEON[i];
    const solid = i % 3 === 0;
    g.fillStyle = solid ? col : '#0a0610';
    g.fillRect(x + 8, 8, 240, 1008);
    g.lineWidth = 12;
    g.strokeStyle = solid ? '#fff2e0' : col;
    g.strokeRect(x + 22, 22, 212, 980);
    g.fillStyle = solid ? '#14040a' : i % 2 ? '#fff4e6' : col;
    const chars = [...text];
    const step = 920 / chars.length;
    g.font = `900 ${Math.min(190, step * 0.95)}px ${FONT}`;
    chars.forEach((ch, k) => g.fillText(ch, x + 128, 52 + step * (k + 0.5)));
  });

  for (let i = 0; i < 8; i++) {
    const x = (i % 4) * 512, y = 1024 + (i >> 2) * 512;
    g.save();
    g.beginPath(); g.rect(x + 6, y + 6, 500, 500); g.clip();
    g.translate(x, y);
    const col = NEON[(i * 3 + 1) % 8], col2 = NEON[(i * 5 + 2) % 8];
    const grd = g.createLinearGradient(0, 0, 512, 512);
    grd.addColorStop(0, col); grd.addColorStop(1, col2);
    g.fillStyle = i % 2 ? '#0b0714' : grd;
    g.fillRect(0, 0, 512, 512);
    if (i === 0) { // hazard notice
      g.fillStyle = '#120208'; g.fillRect(0, 150, 512, 212);
      g.fillStyle = '#ffd23e'; g.font = `900 150px ${FONT}`; g.fillText('避難', 256, 262);
      for (let k = -1; k < 9; k++) { g.beginPath(); g.moveTo(k * 70, 150); g.lineTo(k * 70 + 40, 150); g.lineTo(k * 70 + 10, 112); g.lineTo(k * 70 - 30, 112); g.fill(); }
    } else if (i === 1) { // eye
      g.strokeStyle = col; g.lineWidth = 16; g.beginPath(); g.ellipse(256, 256, 210, 110, 0, 0, 7); g.stroke();
      g.fillStyle = col2; g.beginPath(); g.arc(256, 256, 88, 0, 7); g.fill();
      g.fillStyle = '#000'; g.fillRect(238, 176, 36, 160);
    } else if (i === 2) { // sun and waves
      g.fillStyle = '#fff1d0'; g.beginPath(); g.arc(256, 210, 120, 0, 7); g.fill();
      g.strokeStyle = '#1a0512'; g.lineWidth = 18;
      for (let k = 0; k < 7; k++) { g.beginPath(); for (let u = 0; u <= 512; u += 16) g.lineTo(u, 270 + k * 34 + Math.sin(u * 0.03 + k) * 12); g.stroke(); }
    } else if (i === 3) {
      g.fillStyle = col; g.font = `900 210px ${FONT}`; g.fillText('24', 256, 200);
      g.fillStyle = '#fff'; g.font = `900 92px ${FONT}`; g.fillText('時間営業', 256, 370);
    } else if (i === 4) {
      g.fillStyle = '#12030a'; g.font = `900 250px ${FONT}`; g.fillText('夜', 256, 266);
    } else if (i === 5) { // equaliser bars
      for (let k = 0; k < 10; k++) { const h = 90 + ((k * 137) % 300); g.fillStyle = k % 2 ? col : col2; g.fillRect(36 + k * 45, 460 - h, 32, h); }
    } else if (i === 6) {
      g.fillStyle = '#fff'; g.font = `900 124px ${FONT}`; g.fillText('未来都市', 256, 200, 470);
      g.fillStyle = '#12030a'; g.fillRect(60, 300, 392, 14); g.font = `900 60px ${FONT}`; g.fillText('第七区', 256, 372);
    } else {
      g.strokeStyle = col2; g.lineWidth = 14;
      for (let k = 1; k < 6; k++) { g.beginPath(); g.arc(256, 256, k * 42, k, k + 4.4); g.stroke(); }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(256, 256, 22, 0, 7); g.fill();
    }
    g.restore();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = anisotropy;
  return t;
}
