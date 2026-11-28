import { Circle, Line, Rect, Txt, makeScene2D } from '@motion-canvas/2d';
import { all, createRef, waitFor } from '@motion-canvas/core';

const values = ['4', '9', '13', '21', '28'];

export default makeScene2D(function* (view) {
  const title = createRef<Txt>();
  const caption = createRef<Txt>();
  const middlePointer = createRef<Txt>();
  const cells = values.map(() => createRef<Rect>());
  const labels = values.map(() => createRef<Txt>());
  const connector = createRef<Line>();

  view.add(<Rect width={1920} height={1080} fill="#101a32" />);
  view.add(<Txt ref={title} y={-350} text="Binary search" fontFamily="Arial" fontSize={76} fontWeight={700} fill="#f8fbff" opacity={0} />);
  view.add(<Txt ref={caption} y={300} text="Start with a sorted array." fontFamily="Arial" fontSize={43} fill="#d7e7ff" opacity={0} />);
  values.forEach((value, index) => {
    const x = (index - 2) * 220;
    view.add(<Rect ref={cells[index]} x={x} y={0} width={170} height={150} radius={24} fill="#263b60" stroke="#6d8dbd" lineWidth={5} />);
    view.add(<Txt ref={labels[index]} x={x} y={0} text={value} fontFamily="Arial" fontSize={55} fontWeight={700} fill="#ffffff" />);
  });
  view.add(<Line ref={connector} points={[[0, 100], [0, 180]]} stroke="#ffd166" lineWidth={7} endArrow />);
  view.add(<Txt ref={middlePointer} x={0} y={230} text="middle" fontFamily="Arial" fontSize={30} fill="#ffd166" opacity={0} />);

  yield* all(title().opacity(1, 1), caption().opacity(1, 1));
  yield* waitFor(4);
  yield* all(cells[2]().fill('#de9e3b', 1), middlePointer().opacity(1, 1), caption().text('Check the middle value: 13.', 1));
  yield* waitFor(3);
  yield* all(cells[0]().opacity(0.25, 1), cells[1]().opacity(0.25, 1), connector().position.x(440, 1), middlePointer().position.x(440, 1), caption().text('Target 21 is larger. Discard the left half.', 1));
  yield* waitFor(3);
  yield* all(cells[2]().opacity(0.25, 1), cells[3]().fill('#de9e3b', 1), connector().position.x(220, 1), middlePointer().position.x(220, 1), caption().text('Check the remaining middle value.', 1));
  yield* waitFor(3);
  yield* all(cells[4]().opacity(0.25, 1), cells[3]().fill('#45bd9a', 1), caption().text('The target is found in the remaining range.', 1));
  yield* waitFor(3);
  yield* all(cells[0]().opacity(1, 1), cells[1]().opacity(1, 1), cells[2]().opacity(1, 1), cells[4]().opacity(1, 1), caption().text('Each comparison removes about half the candidates.', 1));
  yield* waitFor(3);
  yield* all(title().text('O(log n) comparisons', 1), caption().text('Binary search is fast because the range shrinks quickly.', 1));
  yield* waitFor(8);
});
