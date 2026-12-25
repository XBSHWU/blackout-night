export const BOARDS = [
  { room: 'classA', x: -11.86, z: -4.4, first: '今天也要準時回家', later: '你還沒回家', changes: (q) => q.carried + q.installed >= 1 },
  { room: 'classB', x: -3.86, z: -4.4, first: '牠聽得見', later: '別出聲', changes: (q) => q.carried + q.installed >= 2 },
  { room: 'classC', x: -11.86, z: 4.4, first: '不要跑', later: '快跑', changes: (q) => q.power },
];
