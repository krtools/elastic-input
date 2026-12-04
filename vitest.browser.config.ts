import { defineConfig } from 'vitest/config';
import type { BrowserCommand } from 'vitest/node';
import { playwright } from '@vitest/browser-playwright';
import path from 'path';

type MouseStep = { type: 'move'; x: number; y: number } | { type: 'down' | 'up'; clickCount?: number } | { type: 'wait'; ms: number } | { type: 'key'; key: string };

/**
 * Real pointer input for the selection-drag tests: a press with a click count
 * and the drag that follows, which DOM-synthesized events cannot give. Step
 * coordinates are the test frame's CSS pixels; the frame may be offset and
 * scaled within the runner page.
 */
const mouseGesture: BrowserCommand<[steps: MouseStep[]]> = async ({ page, frame }, steps) => {
  const testFrame = await frame();
  const box = await (await testFrame.frameElement()).boundingBox();
  if (!box) throw new Error('The test frame has no box');
  const scale = box.width / await testFrame.evaluate(() => window.innerWidth);
  for (const step of steps) {
    if (step.type === 'wait') { await new Promise(r => setTimeout(r, step.ms)); continue; }
    if (step.type === 'key') { await page.keyboard.press(step.key); continue; }
    if (step.type === 'move') await page.mouse.move(box.x + step.x * scale, box.y + step.y * scale);
    else if (step.type === 'down') await page.mouse.down({ clickCount: step.clickCount });
    else await page.mouse.up({ clickCount: step.clickCount });
  }
};

const browsers = (process.env.EI_BROWSERS || 'chromium').split(',') as ('chromium' | 'firefox' | 'webkit')[];

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    include: ['src/__tests__/browser/**/*.test.{ts,tsx}'],
    // Firefox and WebKit give the keyboard to one page at a time, so test files
    // running side by side take each other's keys: with either, one file at a time
    fileParallelism: browsers.every(b => b === 'chromium'),
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      // Desktop size: the default (414px) is narrow enough to switch the
      // suggestions to the sheet presentation; phone tests set page.viewport()
      viewport: { width: 1280, height: 800 },
      // Chromium by default; EI_BROWSERS=chromium,firefox,webkit runs the same suites in each
      instances: browsers.map(browser => ({ browser })),
      commands: { mouseGesture },
    },
  },
});
