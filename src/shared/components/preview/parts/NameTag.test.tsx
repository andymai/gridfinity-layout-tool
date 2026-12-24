import { createRef } from 'react';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { NameTagHandle } from './NameTag';
import { NameTag } from './NameTag';

it('stays beside the pointer and inside the view', () => {
  const handle = createRef<NameTagHandle>();
  const { container } = render(<NameTag handle={handle} name="Front wall" />);
  const tag = container.firstElementChild as HTMLElement;
  Object.defineProperty(tag, 'offsetWidth', { value: 80 });
  Object.defineProperty(tag, 'offsetHeight', { value: 24 });
  const view = { left: 100, top: 50, width: 600, height: 400 } as DOMRect;
  (tag.parentElement as HTMLElement).getBoundingClientRect = () => view;
  handle.current?.moveTo(300, 200);
  expect(tag.style.transform).toBe('translate(214px, 164px)');
  handle.current?.moveTo(690, 445);
  expect(tag.style.transform).toBe('translate(512px, 357px)');
});
