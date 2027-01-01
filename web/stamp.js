function stampLines(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const char of Array.from(text)) {
    if (line && ctx.measureText(line + char).width > width) {
      const space = line.lastIndexOf(' ');
      if (space > 0) {
        lines.push(line.slice(0, space));
        line = line.slice(space + 1);
      } else {
        lines.push(line);
        line = '';
      }
    }
    if (line || char !== ' ') line += char;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
function drawBetStamp(bet, amount, netAmount, odds) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image export unavailable');
  const width = 1080;
  const pad = 72;
  const contentWidth = width - 2 * pad;
  const font = 'system-ui, sans-serif';
  const ink = '#f0f4ef';
  const muted = '#aebbb0';
  const statusColors = {Won:'#d0fa78',Lost:'#ffaaa2',Pending:'#ffd88a','Cash out':'#a7e6ff'};
  const accent = statusColors[bet.status] ?? '#d6ded7';
  const meta = [bet.matchup,bet.sport,bet.book,bet.type,bet.date].filter(Boolean).join('  ·  ');

  ctx.font = '750 68px ' + font;
  const picks = stampLines(ctx,bet.pick,contentWidth);
  ctx.font = '500 31px ' + font;
  const info = stampLines(ctx,meta,contentWidth);
  const selfReportedY = 575 + 80 * (picks.length - 1) + 45 * (info.length - 1);
  canvas.width = width;
  canvas.height = selfReportedY + 58;

  function text(value,x,y,size,color,weight = 600) {
    ctx.font = weight + ' ' + size + 'px ' + font;
    ctx.fillStyle = color;
    ctx.fillText(value,x,y);
  }
  ctx.fillStyle = '#101312';
  ctx.fillRect(0,0,width,canvas.height);
  ctx.fillStyle = accent;
  ctx.fillRect(0,0,width,12);
  ctx.strokeStyle = '#344139';
  ctx.lineWidth = 2;
  ctx.strokeRect(31,31,width-62,canvas.height-62);
  text('EXEC BET LEDGER',pad,102,33,ink,800);

  const stamp = bet.status.toUpperCase();
  ctx.save();
  ctx.translate(width-pad-125,107);
  ctx.rotate(-0.075);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(-125,-34,250,68);
  ctx.textAlign = 'center';
  text(stamp,0,12,34,accent,850);
  ctx.restore();

  let y = 234;
  for (const pick of picks) {text(pick,pad,y,68,ink,750);y += 80;}
  y -= 20;
  for (const label of info) {text(label,pad,y,31,muted,500);y += 45;}
  y += 21;
  ctx.fillStyle = '#344139';
  ctx.fillRect(pad,y,contentWidth,2);
  const columns = [['ODDS',odds],['STAKE',amount],[bet.status==='Pending'?'RESULT':'NET',netAmount]];
  columns.forEach(([label,value],index)=>{
    const x = pad + index * (contentWidth / 3);
    text(label,x,y+52,25,muted,750);
    ctx.font = '750 46px ' + font;
    const max = contentWidth / 3 - 20;
    const size = Math.min(46,46 * max / ctx.measureText(value).width);
    text(value,x,y+113,size,index===2?accent:ink,750);
  });
  text('SELF-REPORTED BET',pad,selfReportedY,22,muted,700);
  return canvas;
}
function exportBetStamp(bet,amount,netAmount,odds) {
  const canvas = drawBetStamp(bet,amount,netAmount,odds);
  const slug = bet.pick.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48);
  const filename = ['exec-bet',bet.date,slug].filter(Boolean).join('-')+'.png';
  return new Promise((resolve,reject)=>{
    canvas.toBlob(blob=>{
      if (!blob) {reject(new Error('Image export unavailable'));return;}
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      resolve();
    },'image/png');
  });
}
