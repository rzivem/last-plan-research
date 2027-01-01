// Always called AFTER a legal candidate move. Only board information is used.
export function pawn810(c,m,net){
  if(m.piece!=='p'||m.captured||m.promotion||net!==-1)return false;
  const step=m.color==='w'?-16:16;
  return [m.to+step-1,m.to+step+1].some(z=>{
    const p=c._board[z];
    return !(z&136)&&p&&p.color!==m.color;
  });
}
export function concession810(m,net){
  if(net===null)return null;
  if(net>=0)return false;
  return m.piece==='p'&&!m.captured&&!m.promotion&&net===-1?true:null;
}
