import { act, renderHook } from '@testing-library/react-native';
import { usePageScroll } from '@/components/photo/widget/pageScroll';

it('moves the page as far as it goes, and says where it is at once', async () => {
  const { result } = await renderHook(() => usePageScroll());
  const { page, props } = result.current;
  const scrollTo = jest.fn();
  await act(async () => {
    (props.ref as { current: unknown }).current = { scrollTo };
    props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } } } as never);
    props.onContentSizeChange(390, 1000);
    props.onScroll({ nativeEvent: { contentOffset: { x: 0, y: 380 } } } as never);
  });
  page.scrollBy(12);
  expect(page.offset()).toBe(392);
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 392, animated: false });
  page.scrollBy(50);
  expect(page.offset()).toBe(400);
  page.scrollBy(50);
  expect(scrollTo).toHaveBeenCalledTimes(2);
  page.scrollBy(-900);
  expect(page.offset()).toBe(0);
});
