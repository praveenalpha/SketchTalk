import { Circle, Line, Rect, Txt, makeScene2D } from '@motion-canvas/2d';
import { all, createRef, waitFor } from '@motion-canvas/core';

export default makeScene2D(function* (view) {
  const title = createRef<Txt>();
  const lumi = createRef<Circle>();
  const milo = createRef<Circle>();
  const caption = createRef<Txt>();
  const stream = createRef<Line>();

  view.add(<Rect width={1920} height={1080} fill="#10132d" />);
  view.add(<Txt ref={title} y={-360} text="Two Little Sparks" fontFamily="Arial" fontSize={72} fontWeight={700} fill="#fff4c2" opacity={0} />);
  view.add(<Txt ref={caption} y={360} text="A small light can still guide a friend." fontFamily="Arial" fontSize={40} fill="#ffffff" opacity={0} />);
  view.add(<Line ref={stream} points={[[-620, 180], [-300, 120], [40, 210], [360, 130], [650, 190]]} stroke="#57b6d8" lineWidth={12} lineCap="round" opacity={0} />);
  view.add(<Circle ref={lumi} x={-500} y={-20} size={100} fill="#ffcf66" shadowColor="#ffcf66" shadowBlur={60} opacity={0} />);
  view.add(<Circle ref={milo} x={500} y={40} size={115} fill="#98e6c7" shadowColor="#98e6c7" shadowBlur={65} opacity={0} />);

  yield* all(title().opacity(1, 1), lumi().opacity(1, 1), caption().opacity(1, 1));
  yield* waitFor(4);
  yield* all(caption().text('Milo stays close when a storm darkens the garden.', 1), milo().opacity(1, 1), lumi().position.x(-260, 2), milo().position.x(250, 2));
  yield* waitFor(3);
  yield* all(stream().opacity(1, 1), caption().text('Together they follow the silver stream.', 1), lumi().position.x(0, 2), milo().position.x(100, 2));
  yield* waitFor(3);
  yield* all(caption().text('The storm passes. Lumi finds her own glow.', 1), lumi().fill('#ffe57c', 1), lumi().shadowBlur(110, 1));
  yield* waitFor(3);
  yield* all(caption().text('Kindness helps two small lights shine farther.', 1), lumi().position.x(-80, 1), milo().position.x(80, 1));
  yield* waitFor(3);
  yield* all(title().text('Brighter together', 1), caption().text('A story about courage and kindness.', 1));
  yield* waitFor(6);
});
