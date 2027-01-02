/* Buza Media Video Studio (CapCut-style): preview, timeline, layers with start/end, keyframes, picture-in-picture, solid-background removal,
   exact MP4 export in the browser, download and post to Facebook / Instagram. Admin only. */
(function(){
  'use strict';
  var ov=null,$=function(id){return document.getElementById(id);};
  function toast(m,t){if(typeof showToast==='function')showToast(m,t||'success');}
    var u8=function(a){return new Uint8Array(a);};
  function cat(list){var n=0,i;for(i=0;i<list.length;i++)n+=list[i].length;var o=new Uint8Array(n),p=0;for(i=0;i<list.length;i++){o.set(list[i],p);p+=list[i].length;}return o;}
  function be(n,b){var o=new Uint8Array(b);for(var i=b-1;i>=0;i--){o[i]=n&255;n=Math.floor(n/256);}return o;}
  function str(s){var o=new Uint8Array(s.length);for(var i=0;i<s.length;i++)o[i]=s.charCodeAt(i);return o;}
  function bx(type){var parts=[].slice.call(arguments,1),b=cat(parts);return cat([be(b.length+8,4),str(type),b]);}
  function fb(type,ver,flags){return bx.apply(null,[type,be(ver*16777216+flags,4)].concat([].slice.call(arguments,3)));}
  var MAT=cat([be(0x10000,4),be(0,4),be(0,4),be(0,4),be(0x10000,4),be(0,4),be(0,4),be(0,4),be(0x40000000,4)]);
  function trak(o,id,mdur){
    var v=o.kind==='v',n=o.samples.length,i;
    var sizes=[],data=[];for(i=0;i<n;i++){sizes.push(be(o.samples[i].data.length,4));}
    var stts=[],run=null;
    for(i=0;i<n;i++){var d=o.samples[i].d;if(run&&run.d===d)run.c++;else{run={c:1,d:d};stts.push(run);}}
    var sttsB=fb.apply(null,['stts',0,0,be(stts.length,4)].concat(stts.map(function(r){return cat([be(r.c,4),be(r.d,4)]);})));
    var entry;
    if(v){
      entry=bx('avc1',u8(6),be(1,2),u8(16),be(o.w,2),be(o.h,2),be(0x480000,4),be(0x480000,4),be(0,4),be(1,2),u8(32),be(0x18,2),be(0xFFFF,2),bx('avcC',o.desc));
    }else if(o.codec==='aac'){
      var asc=o.desc,dec=cat([u8([0x40,0x15,0,0,0]),be(0,4),be(0,4),u8([5,asc.length]),asc]),
          es=cat([u8([3,3+2+dec.length+5+3,0,0,0]),u8([4,dec.length]),dec,u8([6,1,2])]);
      es=cat([u8([3,es.length-2+0]),es.subarray(2)]);
      entry=bx('mp4a',u8(6),be(1,2),u8(8),be(o.ch,2),be(16,2),be(0,2),be(0,2),be(o.sr*65536,4),fb('esds',0,0,es));
    }else{
      entry=bx('Opus',u8(6),be(1,2),u8(8),be(o.ch,2),be(16,2),be(0,2),be(0,2),be(48000*65536,4),bx('dOps',u8([0,o.ch]),be(o.pre||312,2),be(o.sr,4),be(0,2),u8([0])));
    }
    var stsd=fb('stsd',0,0,be(1,4),entry);
    var kf=[];if(v)for(i=0;i<n;i++)if(o.samples[i].key)kf.push(be(i+1,4));
    var stbl=[stsd,sttsB];
    if(v)stbl.push(fb.apply(null,['stss',0,0,be(kf.length,4)].concat(kf)));
    stbl.push(fb('stsc',0,0,be(1,4),be(1,4),be(n,4),be(1,4)));
    stbl.push(fb.apply(null,['stsz',0,0,be(0,4),be(n,4)].concat(sizes)));
    stbl.push(fb('stco',0,0,be(1,4),be(o.offset||0,4)));
    var minf=bx('minf',v?fb('vmhd',0,1,be(0,2),u8(6)):fb('smhd',0,0,be(0,2),be(0,2)),
      bx('dinf',fb('dref',0,0,be(1,4),fb('url ',0,1))),bx.apply(null,['stbl'].concat(stbl)));
    var mdhd=fb('mdhd',0,0,be(0,4),be(0,4),be(o.ts,4),be(Math.round(o.dur*o.ts),4),be(0x55C4,2),be(0,2));
    var hdlr=fb('hdlr',0,0,be(0,4),str(v?'vide':'soun'),u8(12),str(v?'VideoHandler':'SoundHandler'),u8(1));
    var tkhd=fb('tkhd',0,3,be(0,4),be(0,4),be(id,4),be(0,4),be(Math.round(mdur*1000),4),u8(8),be(0,2),be(0,2),be(v?0:0x100,2),be(0,2),MAT,be(v?o.w*65536:0,4),be(v?o.h*65536:0,4));
    return bx('trak',tkhd,bx('mdia',mdhd,hdlr,minf));
  }
  function mux(vid,aud){
    var dur=vid.dur;
    var ftyp=bx('ftyp',str('isom'),be(512,4),str('isom'),str('iso2'),str('avc1'),str('mp41'));
    function moov(){
      var tr=[trak(vid,1,dur)];if(aud)tr.push(trak(aud,2,dur));
      var mvhd=fb('mvhd',0,0,be(0,4),be(0,4),be(1000,4),be(Math.round(dur*1000),4),be(0x10000,4),be(0x100,2),u8(10),MAT,u8(24),be(aud?3:2,4));
      return bx.apply(null,['moov',mvhd].concat(tr));
    }
    vid.offset=0;if(aud)aud.offset=0;
    var size=moov().length,base=ftyp.length+size+8;
    vid.offset=base;var vb=0;vid.samples.forEach(function(s){vb+=s.data.length;});
    if(aud)aud.offset=base+vb;
    var parts=[ftyp,moov()],body=[];
    vid.samples.forEach(function(s){body.push(s.data);});if(aud)aud.samples.forEach(function(s){body.push(s.data);});
    var bl=0;body.forEach(function(b){bl+=b.length;});
    parts.push(be(bl+8,4),str('mdat'));
    return new Blob(parts.concat(body),{type:'video/mp4'});
  }
  function seekTo(v,t){
    return new Promise(function(res){
      var done=false,f=function(){if(done)return;done=true;v.removeEventListener('seeked',f);clearTimeout(to);res();};
      var to=setTimeout(f,6000);v.addEventListener('seeked',f);v.currentTime=t;
    });
  }

  var FMT={banner:[1080,1528],'9:16':[1080,1920],'1:1':[1080,1080],'16:9':[1920,1080]},FMTS=['banner','9:16','1:1','16:9'],FLAB={banner:'Banner','9:16':'9:16','1:1':'1:1','16:9':'16:9'};
  var st={fmt:'banner',ban:'buza',fit:'fill',snd:true,pps:60,head:'',headCols:[],headColT:'',headSize:100,tab:'YOUR LABEL'};
  /* the Buza Media banner: frame laid over the video, headline in the blue box (template units 1810 x 2560) */
  var BR1100={logo:[30,30,190,130],lt:[42,55,330,70],tab:[55,1079,520,70],foot:[60,1472,980,83],bg:'#1f64fd',fs:56};
  var BANS=[
    {id:'buza',name:'Buza Media',src:'frame-buza.png',W:1810,H:2560,area:{x:9,y:8,w:1793,h:1846},box:{x:181,y:1949,w:1455,h:339},br:{logo:[55,55,300,200],lt:[68,95,560,100],tab:[150,1765,780,110],foot:[100,2424,1610,136],bg:'#1f65fb',fs:92}},
    {id:'buza45',name:'Buza Media · Post size (4:5)',src:'frame-buza-45.png',W:1810,H:2262,area:{x:9,y:8,w:1793,h:1548},box:{x:181,y:1651,w:1455,h:339},br:{logo:[55,55,300,200],lt:[68,95,560,100],tab:[150,1467,780,110],foot:[100,2126,1610,136],bg:'#1f65fb',fs:92}},
    {id:'xmas',name:'Buza Christmas',src:'frame-buza-christmas.png',W:1810,H:2560,area:{x:9,y:8,w:1793,h:1846},box:{x:181,y:1949,w:1455,h:339},br:{logo:[55,55,300,200],lt:[68,95,560,100],tab:[150,1765,780,110],foot:[100,2424,1610,136],bg:'#1f65fb',fs:92}},
    {id:'newsong',name:'New Song',src:'frame-newsong.png',W:1100,H:1555,area:{x:9,y:7,w:1084,h:1122},box:{x:110,y:1184,w:884,h:206},br:BR1100},
    {id:'stars',name:'Football Stars',src:'frame-stars.png',W:1100,H:1555,area:{x:9,y:7,w:1084,h:1122},box:{x:110,y:1184,w:884,h:206},br:BR1100},
    {id:'custom',name:'Buza Media + your label',src:'frame-custom.png',W:1100,H:1555,area:{x:9,y:7,w:1084,h:1122},box:{x:110,y:1184,w:884,h:206},tab:{x:26,y:1012,w:452,h:55},br:BR1100}
  ],BANIMG={},BRIMG={};
  function BR(){try{return String(window.BUZA_BRAND||'').replace(/\s+/g,' ').trim().slice(0,24);}catch(e){return '';}}
  function bname(b){var n=BR();return n?String(b.name).replace(/Buza Media/g,n):b.name;}
  function fitText(g,t,maxW,maxH,w){var px=maxH;g.font=(w||800)+' '+px+'px '+HFONT_B;while(g.measureText(t).width>maxW&&px>12){px-=2;g.font=(w||800)+' '+px+'px '+HFONT_B;}return px;}
  var HFONT_B='Poppins,Inter,"Arial Black",Arial,sans-serif';
  /* creator accounts: the Buza Media logo / name / Instagram handle on the frames are replaced by the creator's own name (Powered by Denis Jackson stays) */
  function brandImg(im,b){
    var nm=BR().toUpperCase();if(!nm||!b.br||!im||!im.naturalWidth)return im;
    var key=b.id+'|'+nm;if(BRIMG[key])return BRIMG[key];
    var c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;var g=c.getContext('2d');g.drawImage(im,0,0);var r=b.br;
    g.clearRect(r.logo[0],r.logo[1],r.logo[2],r.logo[3]);
    g.fillStyle=r.bg;g.fillRect(r.tab[0],r.tab[1],r.tab[2],r.tab[3]);
    g.fillStyle='#ffffff';g.fillRect(r.foot[0],r.foot[1],r.foot[2],r.foot[3]);
    g.textBaseline='middle';g.textAlign='left';
    g.shadowColor='rgba(0,0,0,.55)';g.shadowBlur=14;g.shadowOffsetY=3;g.fillStyle='#ffffff';
    var px=fitText(g,nm,r.lt[2],r.lt[3]);g.fillText(nm,r.lt[0],r.lt[1]+r.lt[3]/2);
    g.shadowColor='transparent';
    px=fitText(g,nm,r.tab[2]-30,r.tab[3]*0.75);g.fillStyle='#ffffff';g.fillText(nm,r.tab[0]+15,r.tab[1]+r.tab[3]/2);
    g.textAlign='center';g.fillStyle='#0b0d11';px=fitText(g,nm,r.foot[2]-60,r.fs);g.fillText(nm,r.foot[0]+r.foot[2]/2,r.foot[1]+r.foot[3]/2);
    BRIMG[key]=c;return c;
  }
  function brandLogo(white){var nm=BR().toUpperCase();if(!nm)return null;var c=document.createElement('canvas');c.width=900;c.height=300;var g=c.getContext('2d');g.textAlign='center';g.textBaseline='middle';fitText(g,nm,860,150);g.fillStyle=white?'#ffffff':'#1f65fb';g.fillText(nm,450,150);c.naturalWidth=900;c.naturalHeight=300;return c;}
  var SP={on:false,dir:'h',vfirst:true,pos:50,img:null,v:null,zoom:1,px:0,py:0,lay:2,big:'l',vbig:true,edit:0,turns:false,fitBak:null},SP3={img:null,v:null,zoom:1,px:0,py:0},spsheet=false;
  function spCur(){return SP.edit===1&&SP.lay===3?SP3:SP;}
  function spBase(W,H){if(st.fmt==='banner'){var kx=W/FR.W,ky=H/FR.H,a=FR.area;return {x:a.x*kx,y:a.y*ky,w:a.w*kx,h:a.h*ky};}return {x:0,y:0,w:W,h:H};}
  function spRects(R){var p=SP.pos/100,a,b,ln;
    if(SP.lay===3){
      var g=SP.big,Bg,S1,S2,l1,l2;
      if(g==='l'){var w1=R.w*p;Bg={x:R.x,y:R.y,w:w1,h:R.h};var sx=R.x+w1,sw=R.w-w1;S1={x:sx,y:R.y,w:sw,h:R.h/2};S2={x:sx,y:R.y+R.h/2,w:sw,h:R.h/2};ln={x:sx,y:R.y,w:0,h:R.h};l2={x:sx,y:R.y+R.h/2,w:sw,h:0};}
      else if(g==='r'){var w2=R.w*(1-p);Bg={x:R.x+R.w-w2,y:R.y,w:w2,h:R.h};var sw2=R.w-w2;S1={x:R.x,y:R.y,w:sw2,h:R.h/2};S2={x:R.x,y:R.y+R.h/2,w:sw2,h:R.h/2};ln={x:R.x+sw2,y:R.y,w:0,h:R.h};l2={x:R.x,y:R.y+R.h/2,w:sw2,h:0};}
      else if(g==='t'){var h1=R.h*p;Bg={x:R.x,y:R.y,w:R.w,h:h1};var sy=R.y+h1,sh2=R.h-h1;S1={x:R.x,y:sy,w:R.w/2,h:sh2};S2={x:R.x+R.w/2,y:sy,w:R.w/2,h:sh2};ln={x:R.x,y:sy,w:R.w,h:0};l2={x:R.x+R.w/2,y:sy,w:0,h:sh2};}
      else{var h2=R.h*(1-p);Bg={x:R.x,y:R.y+R.h-h2,w:R.w,h:h2};var sh3=R.h-h2;S1={x:R.x,y:R.y,w:R.w/2,h:sh3};S2={x:R.x+R.w/2,y:R.y,w:R.w/2,h:sh3};ln={x:R.x,y:R.y+sh3,w:R.w,h:0};l2={x:R.x+R.w/2,y:R.y,w:0,h:sh3};}
      return SP.vbig?{rv:Bg,rp:S1,rq:S2,line:ln,line2:l2}:{rv:S1,rp:Bg,rq:S2,line:ln,line2:l2};}
    if(SP.dir==='h'){var wv=R.w*p;a={x:R.x,y:R.y,w:wv,h:R.h};b={x:R.x+wv,y:R.y,w:R.w-wv,h:R.h};ln={x:R.x+wv,y:R.y,w:0,h:R.h};}
    else{var hv=R.h*p;a={x:R.x,y:R.y,w:R.w,h:hv};b={x:R.x,y:R.y+hv,w:R.w,h:R.h-hv};ln={x:R.x,y:R.y+hv,w:R.w,h:0};}
    return {rv:SP.vfirst?a:b,rp:SP.vfirst?b:a,line:ln};}
  function drawMedia(c,m,r,preview,label,W){
    c.save();c.beginPath();c.rect(r.x,r.y,r.w,r.h);c.clip();c.fillStyle='#161a21';c.fillRect(r.x,r.y,r.w,r.h);
    var sv=m.v&&m.v.el&&m.v.el.readyState>=2&&m.v.el.videoWidth?m.v.el:null,im=sv||m.img,iw=sv?sv.videoWidth:(im&&im.naturalWidth),ih=sv?sv.videoHeight:(im&&im.naturalHeight);
    if(im&&(sv||im.complete)&&iw){var zz=m.zoom||1,k=Math.max(r.w/iw,r.h/ih)*zz,dw=iw*k,dh=ih*k,mx=Math.max(0,(dw-r.w)/2),my=Math.max(0,(dh-r.h)/2);
      c.drawImage(im,r.x+(r.w-dw)/2+clamp((m.px||0)*mx,-mx,mx),r.y+(r.h-dh)/2+clamp((m.py||0)*my,-my,my),dw,dh);}
    else if(preview){c.fillStyle='#8b93a1';c.textAlign='center';c.textBaseline='middle';c.font='600 '+Math.round(W/(SP.lay===3?30:22))+'px '+HFONT;c.fillText(label,r.x+r.w/2,r.y+r.h/2);}
    c.restore();
  }
  function drawSplit(c,W,H,vid,preview){
    var R=spBase(W,H),q=spRects(R);
    drawBase(c,W,H,vid,q.rv);
    drawMedia(c,SP,q.rp,preview,B.img?'Choose photo 2':(SP.lay===3?'Picture 2':'Choose picture'),W);
    if(q.rq)drawMedia(c,SP3,q.rq,preview,'Picture 3',W);
    var th=Math.max(3,Math.round(W*0.006));c.fillStyle='#ffffff';
    var dl=function(l){if(l.h===0)c.fillRect(l.x,l.y-th/2,l.w,th);else c.fillRect(l.x-th/2,l.y,th,l.h);};
    dl(q.line);if(q.line2)dl(q.line2);
    if(preview){var cx=SP.dir==='h'?q.line.x:q.line.x+q.line.w/2,cy=SP.dir==='h'?q.line.y+q.line.h/2:q.line.y,r=W*0.034;
      c.beginPath();c.arc(cx,cy,r,0,Math.PI*2);c.fillStyle='#ffffff';c.fill();c.strokeStyle='rgba(0,0,0,.35)';c.lineWidth=Math.max(1,W/300);c.stroke();
      c.fillStyle='#16d8e6';var a=r*0.45;c.beginPath();
      if(SP.dir==='h'){c.moveTo(cx-a*1.5,cy);c.lineTo(cx-a*0.4,cy-a);c.lineTo(cx-a*0.4,cy+a);c.moveTo(cx+a*1.5,cy);c.lineTo(cx+a*0.4,cy-a);c.lineTo(cx+a*0.4,cy+a);}
      else{c.moveTo(cx,cy-a*1.5);c.lineTo(cx-a,cy-a*0.4);c.lineTo(cx+a,cy-a*0.4);c.moveTo(cx,cy+a*1.5);c.lineTo(cx-a,cy+a*0.4);c.lineTo(cx+a,cy+a*0.4);}
      c.fill();}
  }
  function fmtD(){if(ytPlain)return plainSize||[1280,720];if(st.fmt==='banner'){var h=Math.round(1080*FR.H/FR.W/2)*2;return [1080,h];}return FMT[st.fmt];}
  var FR={W:1810,H:2560,area:BANS[0].area,box:BANS[0].box,tab:null,img:null,tc:'#ffffff',al:'center',nc:false,maxfs:260,bg:null};
  function banOf(id){for(var i=0;i<BANS.length;i++)if(BANS[i].id===id)return BANS[i];return BANS[0];}
  function setBanner(id){
    var b=banOf(id);st.ban=b.id;FR.W=b.W;FR.H=b.H;FR.area=b.area;FR.box=(b.id==='mine')?b.box:{x:b.box.x,y:b.box.y,w:b.box.w,h:b.box.h};FR.tab=b.tab||null;FR.tc=b.tc||'#ffffff';FR.al=b.al||'center';FR.nc=!!b.nc;FR.maxfs=b.maxfs||260;FR.bg=b.bg||null;
    if(BANIMG[b.id]&&BANIMG[b.id].complete&&BANIMG[b.id].naturalWidth){FR.img=brandImg(BANIMG[b.id],b);draw();return;}
    FR.img=null;var im=BANIMG[b.id]||new Image();BANIMG[b.id]=im;im.onload=function(){if(st.ban===b.id){FR.img=brandImg(im,b);draw();}};if(b.cors)im.crossOrigin='anonymous';if(!im.src)im.src=b.src;draw();
  }
  var HFONT='Poppins,Inter,"Arial Black",Arial,sans-serif',HLH=1.12;
  var B={file:null,url:null,el:null,w:0,h:0,dur:0,start:0,end:0};
  var L=[],sel=null,idc=0,T=0,playing=false,raf=0,busy=false,cancel=false,result=null,drag=null,panel=false,lastSet=-9,LOGO={wh:null,col:null};
  var cv,ctx,small=document.createElement('canvas'),thumb=null,hsheet=false,bsheet=false,ssheet=false,ptrs={},gest=null,clipSel=false;
  var ICO={"ti-video": "<rect x=\"3\" y=\"6\" width=\"13\" height=\"12\" rx=\"2.5\"/><path d=\"M16 10.5l5-3v9l-5-3z\"/>", "ti-star": "<path d=\"M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.8l6-.8z\"/>", "ti-typography": "<path d=\"M5 7V5h14v2M12 5v14M9 19h6\"/>", "ti-photo": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"3\"/><circle cx=\"9\" cy=\"10\" r=\"1.6\"/><path d=\"M21 16l-5-5-9 9\"/>", "ti-picture-in-picture": "<rect x=\"8\" y=\"8\" width=\"13\" height=\"13\" rx=\"3\"/><path d=\"M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2\"/>", "ti-aspect-ratio": "<path d=\"M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5\"/>", "ti-volume": "<path d=\"M4 9v6h4l5 4V5L8 9H4z\"/><path d=\"M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11\"/>", "ti-volume-off": "<path d=\"M4 9v6h4l5 4V5L8 9H4z\"/><path d=\"M17 9.5l4.5 5M21.5 9.5l-4.5 5\"/>", "ti-chevron-left": "<path d=\"M15 5l-7 7 7 7\"/>", "ti-adjustments": "<path d=\"M4 7h9M17 7h3M4 17h3M11 17h9\"/><circle cx=\"15\" cy=\"7\" r=\"2\"/><circle cx=\"9\" cy=\"17\" r=\"2\"/>", "ti-diamond": "<path d=\"M12 3l9 9-9 9-9-9z\"/>", "ti-diamond-filled": "<path d=\"M12 3l9 9-9 9-9-9z\" fill=\"currentColor\"/>", "ti-wand": "<path d=\"M5 19L16 8M14 6l4 4M7 4v3M5.5 5.5h3M19 14v3M17.5 15.5h3\"/>", "ti-palette": "<path d=\"M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3z\"/><circle cx=\"7.5\" cy=\"11\" r=\"1\"/><circle cx=\"10\" cy=\"7\" r=\"1\"/><circle cx=\"15\" cy=\"7\" r=\"1\"/>", "ti-arrow-bar-up": "<path d=\"M12 20V6M6 12l6-6 6 6\"/>", "ti-arrow-bar-down": "<path d=\"M12 4v14M6 12l6 6 6-6\"/>", "ti-trash": "<path d=\"M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3\"/>", "ti-frame": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"M3 16h18\"/>", "ti-heading": "<path d=\"M6 4v16M18 4v16M6 12h12\"/>", "ti-cut": "<circle cx=\"6\" cy=\"6\" r=\"3\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><path d=\"M8.6 7.6L20 18M8.6 16.4L20 6\"/>", "ti-reset": "<path d=\"M4 12a8 8 0 1 0 3-6.2M4 4v5h5\"/>", "x": "<path d=\"M6 6l12 12M18 6L6 18\"/>", "minus": "<path d=\"M5 12h14\"/>", "plus": "<path d=\"M12 5v14M5 12h14\"/>", "play": "<path d=\"M8 5l11 7-11 7z\" fill=\"currentColor\"/>", "pause": "<rect x=\"6\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\" fill=\"currentColor\"/><rect x=\"14\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\" fill=\"currentColor\"/>"};
  function sym(n,sz){var d=ICO[n];if(!d)return '';sz=sz||24;return '<svg width="'+sz+'" height="'+sz+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';}
  function fmt(t){t=Math.max(0,t);var m=Math.floor(t/60),s=t-m*60;return (m<10?'0':'')+m+':'+(s<10?'0':'')+s.toFixed(1);}
  function clamp(v,a,b){return Math.max(a,Math.min(b,v));}

  /* ---------- screen ---------- */
  var CSS='#vs-ov{position:fixed;inset:0;overscroll-behavior:none;z-index:100000;background:#0e1014;color:#e8eaee;display:flex;flex-direction:column;font:14px/1.3 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;-webkit-user-select:none;user-select:none}'+
  'body.vs-pic #tb-split,body.vs-pic #tb-cutm,body.vs-pic #tb-cc1,body.vs-pic #tb-cc2,body.vs-pic #tb-cundo,body.vs-pic #vs-spd,body.vs-pic #vs-play{display:none!important}'+
  'body.vs-brand #vs-post,body.vs-brand #vs-yt,body.vs-brand #vs-sch,body.vs-brand #tb-split,body.vs-brand #vs-ytt,body.vs-brand #vs-gap,body.vs-brand #vs-credit{display:none!important}'+
  '#vs-ov *{box-sizing:border-box}#vs-ov button{font:inherit;color:inherit;cursor:pointer}'+
  '#vs-ov .top{display:flex;align-items:center;gap:.5rem;padding:.55rem .7rem;flex:0 0 auto}'+
  '#vs-ov .ib{background:none;border:0;color:#e8eaee;font-size:1.4rem;padding:.2rem .4rem}'+
  '#vs-ov .pill{background:#22252c;border:0;border-radius:8px;padding:.4rem .7rem;font-weight:600}'+
  '#vs-ov .exp{background:#16d8e6;color:#001417;border:0;border-radius:8px;padding:.45rem 1rem;font-weight:800}'+
  '#vs-ov .stage{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;padding:.2rem .7rem;position:relative}'+
  '#vs-ov .stage{touch-action:none;overscroll-behavior:none}#vs-ov canvas#vs-cv{max-width:100%;max-height:100%;border-radius:6px;background:#000;touch-action:none;box-shadow:0 0 0 1px #2a2e36}'+
  '#vs-ov .empty{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.7rem;pointer-events:none}'+
  '#vs-ov .empty button i{font-style:normal}#vs-ov .empty button{pointer-events:auto;background:#16d8e6;color:#001417;border:0;border-radius:999px;padding:.8rem 1.6rem;font-weight:800;font-size:1rem}'+
  '#vs-ov .tp{display:flex;align-items:center;justify-content:space-between;padding:.25rem .8rem;flex:0 0 auto;color:#9aa1ad;font-size:.8rem}'+
  '#vs-ov .tp .mid{display:flex;align-items:center;gap:.8rem}#vs-ov .tp .play{font-size:1.7rem;color:#fff}'+
  '#vs-ov .tlw{position:relative;flex:0 0 auto;background:#14171c;border-top:1px solid #23272f}'+
  '#vs-ov .tls{overflow:auto;max-height:34vh;touch-action:pan-x pan-y;scrollbar-width:none;overscroll-behavior:contain}#vs-ov .tls::-webkit-scrollbar{display:none}'+
  '#vs-ov .tli{position:relative;min-height:100px}'+
  '#vs-ov .ph{position:absolute;left:50%;top:0;bottom:0;width:2px;background:#fff;pointer-events:none;z-index:5;transform:translateX(-1px)}'+
  '#vs-ov .rul{position:relative;height:22px;color:#7d8491;font-size:.65rem}#vs-ov .rul i{position:absolute;top:0;width:1px;height:8px;background:#4a505b}#vs-ov .rul b{position:absolute;top:9px;font-weight:500;transform:translateX(-50%)}'+
  '#vs-ov .clip{position:relative;height:52px;border-radius:6px;overflow:hidden;background:#2a2e36}#vs-ov .clip canvas{position:absolute;inset:0;width:100%;height:100%}'+
  '#vs-ov .cutx{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(45deg,rgba(225,29,72,.85) 0 6px,rgba(20,20,24,.85) 6px 12px);border-left:2px solid #fb7185;border-right:2px solid #fb7185;pointer-events:none;z-index:2}#vs-ov .cmk{position:absolute;top:0;bottom:0;width:3px;background:#facc15;pointer-events:none;z-index:3}'+
  '#vs-ov .dim{position:absolute;top:0;bottom:0;background:rgba(0,0,0,.62);pointer-events:none}'+
  '#vs-ov .clip.sel{outline:3px solid #16d8e6;outline-offset:-3px}#vs-ov .hd{position:absolute;top:0;bottom:0;width:30px;background:#fff;border-radius:6px;touch-action:none;display:flex;align-items:center;justify-content:center;color:#111;font-size:.7rem;z-index:3}'+
  '#vs-ov .row{position:relative;height:30px;margin-top:4px}'+
  '#vs-ov .bar{position:absolute;top:0;height:30px;border-radius:6px;padding:0 20px;display:flex;align-items:center;font-size:.72rem;font-weight:700;color:#fff;overflow:hidden;white-space:nowrap;touch-action:none;border:2px solid transparent}'+
  '#vs-ov .bar.sel{border-color:#fff}#vs-ov .bar .e{position:absolute;top:0;bottom:0;width:16px;background:rgba(255,255,255,.55);touch-action:none}#vs-ov .bar .e.l{left:0;border-radius:5px 0 0 5px}#vs-ov .bar .e.r{right:0;border-radius:0 5px 5px 0}'+
  '#vs-ov .kf{position:absolute;top:9px;width:11px;height:11px;background:#ffd23f;transform:translateX(-50%) rotate(45deg);border:1px solid #6b5400;z-index:4;pointer-events:none}'+
  '#vs-ov .sheet{background:#191c22;border-top:1px solid #272b33;padding:.5rem .8rem;max-height:34vh;overflow:auto;flex:0 0 auto}'+
  '#vs-ov .sl{display:flex;align-items:center;gap:.6rem;margin:.3rem 0;font-size:.8rem}#vs-ov .sl span{width:74px;color:#9aa1ad}#vs-ov .sl input{flex:1}'+
  '#vs-ov .sheet textarea{width:100%;background:#0e1014;color:#fff;border:1px solid #333944;border-radius:8px;padding:.5rem;font:inherit}'+
  '#vs-ov .sheet label{color:#c5cad3;font-size:.8rem;display:flex;align-items:center;gap:.4rem}'+
  '#vs-ov .tb{display:flex;gap:.1rem;overflow-x:auto;padding:.3rem .4rem calc(.4rem + env(safe-area-inset-bottom));background:#0e1014;border-top:1px solid #23272f;flex:0 0 auto;scrollbar-width:none}#vs-ov .tb::-webkit-scrollbar{display:none}'+
  '#vs-ov .tb button{background:none;border:0;min-width:66px;padding:.35rem .3rem;display:flex;flex-direction:column;align-items:center;gap:.15rem;font-size:.68rem;color:#c5cad3;flex:0 0 auto}#vs-ov .tb button i{font-style:normal;font-size:1.3rem;line-height:1.5rem;color:#fff}#vs-ov .tb button:disabled{opacity:.35}'+
  '#vs-ov .tb button.on i{color:#16d8e6}'+
  '#vs-ov .scr{position:absolute;inset:0;background:#0e1014;z-index:10;overflow:auto;padding:1rem}'+
  '#vs-ov .scr .card{max-width:420px;margin:0 auto}#vs-ov .scr video{width:100%;max-height:52vh;border-radius:10px;background:#000;display:block;margin:.6rem 0}'+
  '#vs-ov .scr input[type=text],#vs-ov .scr textarea{width:100%;background:#191c22;color:#fff;border:1px solid #333944;border-radius:8px;padding:.55rem;font:inherit;margin:.2rem 0 .5rem}'+
  '#vs-ov .scr .btn2{display:inline-flex;gap:.4rem;align-items:center;justify-content:center;border:0;border-radius:10px;padding:.7rem 1rem;font-weight:700;margin:.2rem .2rem .2rem 0;background:#272b33}#vs-ov .scr .btn2.p{background:#16d8e6;color:#001417}';
  var CSS2='#vs-ov{--ac:#16d8e6;--bg:#0b0d11;--p1:#14171d;--p2:#1b1f27;--p3:#252a33;--tx:#eceff4;--mu:#8b93a1;--ln:#262b34;background:radial-gradient(120% 70% at 50% 0%,#151a24 0%,var(--bg) 60%)}'+
  '#vs-ov button{-webkit-tap-highlight-color:transparent;transition:transform .08s,background .15s,opacity .15s}#vs-ov button:active:not(:disabled){transform:scale(.94)}'+
  '#vs-ov button:focus-visible,#vs-ov input:focus-visible,#vs-ov textarea:focus-visible{outline:2px solid var(--ac);outline-offset:2px}'+
  '#vs-ov .top{padding:.6rem .8rem;gap:.45rem}#vs-ov .ttl{flex:1;font-weight:800;letter-spacing:.01em;font-size:.95rem;color:var(--tx);padding-left:.2rem}'+
  '#vs-ov .ib{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:50%;background:var(--p2);padding:0;color:var(--tx);border:0}'+
  '#vs-ov .pill{background:var(--p2);border:1px solid var(--ln);border-radius:999px;padding:.45rem .85rem;font-weight:700;font-size:.8rem;color:var(--tx)}'+
  '#vs-ov .exp{background:linear-gradient(135deg,#2be4f2,#12b8e8);border-radius:999px;padding:.55rem 1.15rem;box-shadow:0 4px 18px rgba(22,216,230,.28)}'+
  '#vs-ov canvas#vs-cv{border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.55),0 0 0 1px #2a2f39}'+
  '#vs-ov .empty{gap:.5rem}#vs-ov .eic{width:68px;height:68px;border-radius:20px;background:var(--p2);border:1px dashed #3a4150;display:flex;align-items:center;justify-content:center;color:var(--ac);margin-bottom:.2rem}'+
  '#vs-ov .empty button{display:inline-flex;align-items:center;gap:.4rem;margin-top:.5rem;box-shadow:0 6px 22px rgba(22,216,230,.3)}'+
  '#vs-ov .tp{padding:.35rem 1rem .45rem;position:relative}#vs-ov .tp #vs-time{font-variant-numeric:tabular-nums;font-size:.78rem;color:var(--mu);letter-spacing:.02em}'+
  '#vs-ov .tp .mid{position:absolute;left:50%;transform:translateX(-50%)}#vs-ov .tp .ib.play{width:52px;height:52px;background:var(--ac);color:#001417;box-shadow:0 4px 16px rgba(22,216,230,.35)}'+
  '#vs-ov .tp>span:last-child{display:flex;gap:.3rem}#vs-ov .tp>span:last-child .ib{width:34px;height:34px}'+
  '#vs-ov .tlw{background:var(--p1);border-top:1px solid var(--ln)}'+
  '#vs-ov .ph{width:2px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.4);border-radius:2px}'+
  '#vs-ov .clip{height:58px;border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,.4)}#vs-ov .clip.sel{outline:2.5px solid var(--ac);outline-offset:-2px}'+
  '#vs-ov .hd{width:28px;background:var(--ac);color:#001417;font-weight:900;font-size:1rem;border-radius:9px}'+
  '#vs-ov .row{height:32px;margin-top:5px}#vs-ov .bar{height:32px;border-radius:9px;font-size:.74rem;box-shadow:0 2px 6px rgba(0,0,0,.35);padding:0 22px;gap:.3rem}#vs-ov .bar .bi{display:inline-flex;margin-right:.2rem}'+
  '#vs-ov .bar.sel{border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.25),0 2px 8px rgba(0,0,0,.4)}#vs-ov .bar .e{background:rgba(255,255,255,.4);width:18px}'+
  '#vs-ov .rul{color:var(--mu)}'+
  '#vs-ov .sheet{background:var(--p2);border-top:1px solid var(--ln);border-radius:18px 18px 0 0;padding:.7rem 1rem .6rem;box-shadow:0 -10px 30px rgba(0,0,0,.35)}'+
  '#vs-ov .sl{margin:.45rem 0}#vs-ov .sl span{color:var(--mu);font-weight:600}#vs-ov input[type=range]{accent-color:var(--ac);height:28px}'+
  '#vs-ov .sheet textarea{background:var(--bg);border-color:#303642;border-radius:12px;padding:.65rem .75rem}'+
  '#vs-ov .sheet input[type=color]{width:34px;height:26px;border:0;background:none;padding:0}'+
  '#vs-ov .sheet .btn2{border:0;border-radius:12px;background:var(--p3);padding:.55rem .9rem;font-weight:700}'+
  '#vs-ov .tb{gap:.2rem;padding:.4rem .5rem calc(.5rem + env(safe-area-inset-bottom));background:var(--p1);border-top:1px solid var(--ln)}'+
  '#vs-ov .tb button{min-width:68px;border-radius:14px;padding:.4rem .3rem .35rem;font-size:.68rem;font-weight:600;color:#aab1be}'+
  '#vs-ov .tb button i{width:34px;height:34px;display:flex;align-items:center;justify-content:center;border-radius:12px;color:var(--tx);line-height:0}'+
  '#vs-ov .tb button.on{color:var(--ac)}#vs-ov .tb button.on i{background:rgba(22,216,230,.14);color:var(--ac)}'+
  '#vs-ov .scr{background:radial-gradient(120% 60% at 50% 0%,#151a24 0%,var(--bg) 60%)}#vs-ov .scr .card{background:var(--p1);border:1px solid var(--ln);border-radius:20px;padding:1rem 1.1rem 1.1rem;box-shadow:0 20px 60px rgba(0,0,0,.5)}'+
  '#vs-ov .scr input[type=text],#vs-ov .scr textarea{background:var(--bg);border-color:#303642;border-radius:12px}'+
  '#vs-ov .scr .btn2{border-radius:12px;background:var(--p3);font-weight:700}#vs-ov .scr .btn2.p{background:linear-gradient(135deg,#2be4f2,#12b8e8)}#vs-ov .scr video{border-radius:14px}'+
  '#vs-ov .ttl{white-space:nowrap;font-size:.9rem}#vs-ov .pill{padding:.42rem .7rem}#vs-ov .tp{padding-top:.5rem;padding-bottom:.7rem;min-height:72px}#vs-ov .tp .mid{z-index:2}#vs-ov .empty{background:rgba(11,13,17,.6);backdrop-filter:blur(3px);border-radius:10px}'+
  '@media (max-width:480px){#vs-ov .top{flex-wrap:wrap;gap:.35rem;padding:max(.5rem,env(safe-area-inset-top)) .55rem .4rem}#vs-ov .ttl{display:none}#vs-ov .top .ib{flex:0 0 auto}#vs-ov .pill{padding:.4rem .6rem;font-size:.74rem;flex:0 0 auto}#vs-ov .exp{margin-left:auto;flex:0 0 auto;padding:.5rem 1rem;font-size:.85rem;position:relative;z-index:5}}'+
  '@media (min-width:900px){#vs-ov .tb{justify-content:center}}'+
  '@media (prefers-reduced-motion:reduce){#vs-ov button{transition:none}}';
  function build(){
    try{if(localStorage.getItem('vs_exporting')==='1'){localStorage.removeItem('vs_exporting');setTimeout(function(){toast('The last export was stopped by the phone (not enough memory). Close other apps and try again, or tap the Speed button to choose Fast.','error');},800);}}catch(e){}
    if(ov)return;
    var s=document.createElement('style');s.textContent=CSS+CSS2;document.head.appendChild(s);
    ov=document.createElement('div');ov.id='vs-ov';ov.style.display='none';
    ov.innerHTML=
     '<div class="top"><button class="ib" id="vs-x" aria-label="Close">'+sym('x',22)+'</button><div class="ttl">Video Studio</div><button class="pill" id="vs-q">Queue</button><button class="pill" id="vs-st">😂 Stories</button><button class="pill" id="vs-fmt">Banner</button><button class="exp" id="vs-exp">Export</button></div>'+
     '<div class="stage" id="vs-stage"><canvas id="vs-cv"></canvas><div class="empty" id="vs-empty"><div class="eic">'+sym('ti-video',34)+'</div><div style="color:#c5cad3;font-weight:600">Start with your video or picture</div><div style="color:#7d8491;font-size:.8rem">Then add your banner, logo, text and more</div><button id="vs-first">'+sym('plus',20)+' Add video or picture</button></div></div>'+
     '<div class="tp"><span id="vs-time">00:00.0 / 00:00.0</span><div class="mid"><button class="ib play" id="vs-play" aria-label="Play">'+sym('play',30)+'</button></div><span><button class="pill" id="vs-spd" style="padding:.3rem .65rem;font-size:.72rem"></button><button class="ib" id="vs-zo" aria-label="Zoom timeline out">'+sym('minus',20)+'</button><button class="ib" id="vs-zi" aria-label="Zoom timeline in">'+sym('plus',20)+'</button></span></div>'+
     '<div class="tlw"><div class="tls" id="vs-tls"><div class="tli" id="vs-tli"></div></div><div class="ph"></div></div>'+
     '<div class="sheet" id="vs-sheet" style="display:none"></div>'+
     '<div class="tb" id="vs-tb"></div>'+
     '<input type="file" id="vs-fv" accept="video/*,image/*" hidden><input type="file" id="vs-fi" accept="image/*" hidden><input type="file" id="vs-fp" accept="video/*" hidden><input type="file" id="vs-fj" accept="video/*" hidden>';
    document.body.appendChild(ov);
    cv=$('vs-cv');ctx=cv.getContext('2d');sizeCv();wire();toolbar();renderTL();draw();
    if(BR()){LOGO.wh=brandLogo(true);LOGO.col=brandLogo(false);document.body.classList.add('vs-brand');}else{[['logo-white.png','wh'],['logo-brand.png','col']].forEach(function(a){var im=new Image();im.onload=function(){LOGO[a[1]]=im;draw();};im.src=a[0];});}
    setBanner(st.ban);BANS.forEach(function(b){if(!BANIMG[b.id]){var i2=new Image();i2.src=b.src;BANIMG[b.id]=i2;}});
    try{if(document.fonts&&document.fonts.load)document.fonts.load('800 40px Poppins').then(function(){BRIMG={};setBanner(st.ban);},draw);}catch(e){}
  }
  var hmove=false,hdrag=null;
  function boxGuide(c,W,H){var kx=W/FR.W,ky=H/FR.H,b=FR.box,x=b.x*kx,y=b.y*ky,w=b.w*kx,h=b.h*ky,r=W/28;c.save();c.strokeStyle='#16d8e6';c.lineWidth=Math.max(2,W/200);c.setLineDash([W/55,W/80]);c.strokeRect(x,y,w,h);c.setLineDash([]);c.fillStyle='#16d8e6';c.beginPath();c.arc(x+w,y+h,r,0,Math.PI*2);c.fill();c.fillStyle='#001417';c.font='800 '+Math.round(r*1.2)+'px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText('\u2921',x+w,y+h+1);c.restore();}
  function saveBox(){if(st.ban!=='mine')return;var m=window.BUZA_MY_BANNER;if(m)m.box={x:FR.box.x,y:FR.box.y,w:FR.box.w,h:FR.box.h};try{if(window.BUZA_BOX_SAVE)window.BUZA_BOX_SAVE({x:Math.round(FR.box.x),y:Math.round(FR.box.y),w:Math.round(FR.box.w),h:Math.round(FR.box.h)});}catch(e){}}
  var mineSeen=false;
  function mineBan(){var m=window.BUZA_MY_BANNER,i,idx=-1;for(i=0;i<BANS.length;i++)if(BANS[i].id==='mine')idx=i;
    if(!m){if(idx>=0){BANS.splice(idx,1);delete BANIMG.mine;mineSeen=false;if(st.ban==='mine')setBanner('buza');}return;}
    var nb={id:'mine',name:'My banner',src:m.url,W:m.w,H:m.h,area:m.area,box:m.box,box0:m.box0||m.box,cors:true};
    if(idx>=0)BANS[idx]=nb;else BANS.push(nb);delete BANIMG.mine;
    if(!mineSeen||st.ban==='mine'){mineSeen=true;setBanner('mine');}}
  /* stop the phone's pull-down-to-refresh while editing: dragging the logo, headline or video must never reload the page */
  /* stop the phone's pull-down-to-refresh while editing, with CSS only (no touch blocking, so every strip and the timeline scroll freely) */
  var pullOn=false,pullSt=null;
  function lockPull(on){var h=document.documentElement,b=document.body;
    if(on&&!pullOn){pullOn=true;pullSt=[h.style.overscrollBehavior,b.style.overscrollBehavior];h.style.overscrollBehavior='none';b.style.overscrollBehavior='none';}
    else if(!on&&pullOn){pullOn=false;h.style.overscrollBehavior=pullSt[0]||'';b.style.overscrollBehavior=pullSt[1]||'';}}
  function open(){build();mineBan();ov.style.display='flex';document.body.style.overflow='hidden';lockPull(true);setTimeout(function(){sizeCv();renderTL();draw();},50);}
  function close(){if(busy&&!confirm('A video is being created. Stop and close?'))return;cancel=true;setPlaying(false);ov.style.display='none';document.body.style.overflow='';lockPull(false);}
  function sizeCv(){var d=fmtD();cv.width=Math.round(d[0]/2);cv.height=Math.round(d[1]/2);var asp=d[0]/d[1];cv.style.aspectRatio=d[0]+'/'+d[1];
    var stg=$('vs-stage');if(!stg)return;var mw=stg.clientWidth-14,mh=stg.clientHeight-6;var w=Math.min(mw,mh*asp),h=w/asp;cv.style.width=Math.max(60,w)+'px';cv.style.height=Math.max(60,h)+'px';}
  window.addEventListener('resize',function(){if(ov&&ov.style.display!=='none'){sizeCv();renderTL();draw();}});

  /* ---------- keyframes: values of a layer at a time ---------- */
  var KEYS=['x','y','w','r','o'];
  function ease(u){return u<.5?2*u*u:1-Math.pow(-2*u+2,2)/2;}
  function evalL(l,t){
    var k=l.kf,o={x:l.x,y:l.y,w:l.w,r:l.r,o:l.o};if(!k||!k.length)return o;
    var a=k[0],b=k[k.length-1],i,r={};
    if(t<=a.t)b=a;else if(t>=b.t)a=b;else{for(i=0;i<k.length-1;i++)if(t>=k[i].t&&t<=k[i+1].t){a=k[i];b=k[i+1];break;}}
    var u=a===b?0:ease((t-a.t)/(b.t-a.t));KEYS.forEach(function(p){r[p]=a[p]+(b[p]-a[p])*u;});return r;
  }
  function kfAt(l,t){for(var i=0;i<(l.kf||[]).length;i++)if(Math.abs(l.kf[i].t-t)<0.05)return l.kf[i];return null;}
  function addKf(l,t){var v=evalL(l,t),k={t:t,x:v.x,y:v.y,w:v.w,r:v.r,o:v.o};l.kf.push(k);l.kf.sort(function(a,b){return a.t-b.t;});return k;}
  function setProp(l,key,val){if(l.kf.length){var k=kfAt(l,T)||addKf(l,T);k[key]=val;}else l[key]=val;}
  function toggleKf(){
    var l=sel&&get(sel);if(!l)return;var k=kfAt(l,T);
    if(k){l.kf.splice(l.kf.indexOf(k),1);if(!l.kf.length){l.x=k.x;l.y=k.y;l.w=k.w;l.r=k.r;l.o=k.o;}toast('Keyframe removed.');}
    else{addKf(l,T);toast('Keyframe added. Now move the playhead, change the size or position, and it will animate.');}
    renderTL();toolbar();draw();
  }

  /* ---------- drawing ---------- */
  function rrect(c,x,y,w,h,r){r=Math.max(0,Math.min(r,w/2,h/2));c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}
  function cover(c,src,sw,sh,W,H){var s=Math.max(W/sw,H/sh),dw=sw*s,dh=sh*s;c.drawImage(src,(W-dw)/2,(H-dh)/2,dw,dh);}
  function qGrad(c,W,H,d){if(FR.bg!=='grad'||st.fmt!=='banner')return d;var g=c.createLinearGradient(0,0,W*0.35,H);g.addColorStop(0,'#03003a');g.addColorStop(0.5,'#0a0098');g.addColorStop(1,'#1a00ee');return g;}
  function drawBase(c,W,H,vid,R){
    R=R||{x:0,y:0,w:W,h:H};
    c.save();c.beginPath();c.rect(R.x,R.y,R.w,R.h);c.clip();
    c.fillStyle=qGrad(c,W,H,'#000');c.fillRect(R.x,R.y,R.w,R.h);
    var v=vid||B.el;if(!v||v.readyState<2||!B.w){c.fillStyle=qGrad(c,W,H,'#161a21');c.fillRect(R.x,R.y,R.w,R.h);c.restore();return;}
    try{
      var z=B.zoom||1,px=B.px||0,py=B.py||0,s0,dw0,dh0,cxo,cyo;
      if(st.fit==='fill'){
        s0=Math.max(R.w/B.w,R.h/B.h)*z;dw0=B.w*s0;dh0=B.h*s0;
        var mx=Math.max(0,(dw0-R.w)/2),my=Math.max(0,(dh0-R.h)/2);
        cxo=clamp(px*R.w,-mx,mx);cyo=clamp(py*R.h,-my,my);if(!vid){B.px=cxo/R.w;B.py=cyo/R.h;}
        c.drawImage(v,R.x+(R.w-dw0)/2+cxo,R.y+(R.h-dh0)/2+cyo,dw0,dh0);
      }else{
        small.width=36;small.height=Math.max(2,Math.round(36*R.h/R.w));small.getContext('2d').drawImage(v,0,0,B.w,B.h,0,0,small.width,small.height);
        c.save();c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';var s1=Math.max(R.w/small.width,R.h/small.height);
        c.drawImage(small,R.x+(R.w-small.width*s1)/2,R.y+(R.h-small.height*s1)/2,small.width*s1,small.height*s1);c.fillStyle='rgba(0,0,0,.25)';c.fillRect(R.x,R.y,R.w,R.h);c.restore();
        var s2=Math.min(R.w/B.w,R.h/B.h)*z,dw=B.w*s2,dh=B.h*s2;c.drawImage(v,R.x+(R.w-dw)/2+px*R.w,R.y+(R.h-dh)/2+py*R.h,dw,dh);
      }
    }catch(e){}
    c.restore();
  }
  function hex(h){var n=parseInt(h.slice(1),16);return [(n>>16)&255,(n>>8)&255,n&255];}
  function keyed(l,src,sw,sh){
    var k=Math.min(1,480/Math.max(sw,sh)),w=Math.max(2,Math.round(sw*k)),h=Math.max(2,Math.round(sh*k));
    if(!l._kc)l._kc=document.createElement('canvas');var c=l._kc;if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    var x=c.getContext('2d',{willReadFrequently:true});x.clearRect(0,0,w,h);
    try{x.drawImage(src,0,0,w,h);var d=x.getImageData(0,0,w,h),p=d.data,kc=hex(l.kc),thr=l.kt*4.4,soft=thr*0.35+1;
      for(var i=0;i<p.length;i+=4){var dr=p[i]-kc[0],dg=p[i+1]-kc[1],db=p[i+2]-kc[2],dist=Math.sqrt(dr*dr+dg*dg+db*db);
        if(dist<thr)p[i+3]=0;else if(dist<thr+soft)p[i+3]=Math.round(p[i+3]*(dist-thr)/soft);}
      x.putImageData(d,0,0);}catch(e){}
    return c;
  }
  function textCanvas(l){
    var key=[l.t,l.c,l.bc,l.bg].join('|');if(l._tk===key&&l._tc)return l._tc;
    var lines=String(l.t||' ').toUpperCase().split(/\r?\n/),f='800 100px Poppins,Inter,Arial,sans-serif',m=document.createElement('canvas').getContext('2d');m.font=f;
    var mw=0;lines.forEach(function(s){mw=Math.max(mw,m.measureText(s).width);});
    var pad=34,c=document.createElement('canvas');c.width=Math.ceil(mw+pad*2);c.height=Math.ceil(lines.length*118+pad*2-8);
    var x=c.getContext('2d');if(l.bg){x.fillStyle=l.bc;rrect(x,0,0,c.width,c.height,28);x.fill();}
    x.font=f;x.textAlign='center';x.textBaseline='middle';x.fillStyle=l.c;if(!l.bg){x.shadowColor='rgba(0,0,0,.55)';x.shadowBlur=14;}
    lines.forEach(function(s,i){x.fillText(s,c.width/2,pad+59+i*118-4);});
    l._tk=key;l._tc=c;return c;
  }
  function srcOf(l){
    if(l.type==='logo'){var im=l.col?LOGO.col:LOGO.wh;return im?{s:im,w:im.naturalWidth,h:im.naturalHeight}:null;}
    if(l.type==='text'){var c=textCanvas(l);return {s:c,w:c.width,h:c.height};}
    if(l.type==='img'){var i=l.el;if(!i||!i.naturalWidth)return null;var r={s:i,w:i.naturalWidth,h:i.naturalHeight};if(l.key){var k=keyed(l,i,r.w,r.h);r={s:k,w:k.width,h:k.height};}return r;}
    if(l.type==='pip'){var v=l.el;if(!v||v.readyState<2||!v.videoWidth)return null;var r2={s:v,w:v.videoWidth,h:v.videoHeight};if(l.key){var k2=keyed(l,v,r2.w,r2.h);r2={s:k2,w:k2.width,h:k2.height};}return r2;}
    return null;
  }
  function box(l,W,H,t){var sr=srcOf(l);if(!sr)return null;var v=evalL(l,t),w=v.w/100*W,h=w*sr.h/sr.w;return {sr:sr,w:w,h:h,cx:v.x*W,cy:v.y*H,v:v};}
  function visible(l,t){return t>=l.t0-0.001&&t<=l.t1+0.001;}
  function drawLayer(c,l,W,H,t){
    if(!visible(l,t))return;var b=box(l,W,H,t);if(!b)return;
    c.save();c.translate(b.cx,b.cy);c.rotate(b.v.r*Math.PI/180);c.globalAlpha=clamp(b.v.o/100,0,1);
    if(l.rd>0&&l.type!=='text'){rrect(c,-b.w/2,-b.h/2,b.w,b.h,l.rd/100*Math.min(b.w,b.h));c.clip();}
    try{c.drawImage(b.sr.s,-b.w/2,-b.h/2,b.w,b.h);}catch(e){}c.restore();
  }
  var HCOL=[['','Default'],['#ff2d2d','Red'],['#ffd400','Yellow'],['#ff8a00','Orange'],['#2fe06a','Green'],['#27d3ff','Blue'],['#ff4fb3','Pink']];
  function wrapLines(c,text,fs,maxW){
    c.font='800 '+fs+'px '+HFONT;var out=[];
    text.toUpperCase().split(/\r?\n/).forEach(function(para){
      var words=para.trim().split(/\s+/).filter(Boolean),line='';
      if(!words.length){out.push('');return;}
      words.forEach(function(w){var t=line?line+' '+w:w;if(!line||c.measureText(t).width<=maxW)line=t;else{out.push(line);line=w;}});
      out.push(line);
    });
    return out;
  }
  function drawTab(c,W,H){
    if(!FR.tab)return;var t=(st.tab||'').trim().toUpperCase();if(!t)return;
    var kx=W/FR.W,ky=H/FR.H,r=FR.tab,x=r.x*kx,y=r.y*ky,w=r.w*kx,h=r.h*ky,fs=Math.floor(h*0.78);
    c.save();c.textAlign='left';c.textBaseline='middle';c.fillStyle='#ffffff';
    do{c.font='italic 800 '+fs+'px '+HFONT;fs-=2;}while(c.measureText(t).width>w&&fs>8);
    c.fillText(t,x,y+h/2+h*0.03);c.restore();
  }
  function drawHeadline(c,W,H,preview){
    var kx=W/FR.W,ky=H/FR.H,b=FR.box,bx=b.x*kx,by=b.y*ky,bw=b.w*kx,bh=b.h*ky,txt=st.head,hint=false;
    if(!txt.trim()){if(!preview)return;txt=FR.nc?'Type your words here':'TYPE YOUR HEADLINE';hint=true;}
    var cols=(!hint&&st.headColT===st.head)?st.headCols:[];
    function U(x){return FR.nc?x:x.toUpperCase();}
    function rich(fs){
      c.font='800 '+fs+'px '+HFONT;var out=[],pos=0;
      txt.split(/\r?\n/).forEach(function(para){
        var re=/\S+/g,m,ws=[];while((m=re.exec(para)))ws.push({s:m[0],i:pos+m.index});
        pos+=para.length+1;
        if(!ws.length){out.push([]);return;}
        var line=[],str='';
        function mk(w){var a=[];for(var k=0;k<w.s.length;k++)a.push({t:U(w.s[k]),k:cols[w.i+k]||null});return a;}
        ws.forEach(function(w){
          var ca=mk(w),wt=U(w.s),t=str?str+' '+wt:wt;
          if(!str||c.measureText(t).width<=bw){if(str)line.push({t:' ',k:line[line.length-1].k});line=line.concat(ca);str=t;}
          else{out.push(line);line=ca;str=wt;}
        });
        out.push(line);
      });
      return out;
    }
    function str(L){return L.map(function(x){return x.t;}).join('');}
    function ok(fs){var Ls=rich(fs);if(Ls.length*fs*HLH>bh)return false;for(var i=0;i<Ls.length;i++)if(c.measureText(str(Ls[i])).width>bw+0.5)return false;return true;}
    var lo=8,hi=Math.round(FR.maxfs*kx),best=8;while(lo<=hi){var mid=(lo+hi)>>1;if(ok(mid)){best=mid;lo=mid+1;}else hi=mid-1;}
    var fs=Math.max(8,Math.floor(best*(st.headSize/100)));if(hint)fs=Math.min(fs,Math.round(90*kx));
    var Ls=rich(fs),lh=fs*HLH,top=by+(bh-Ls.length*lh)/2+lh/2;
    c.save();c.textAlign='left';c.textBaseline='middle';if(hint)c.globalAlpha=0.4;var dc=FR.tc||'#ffffff';
    for(var i=0;i<Ls.length;i++){
      var runs=[],L=Ls[i];
      L.forEach(function(x){var r=runs[runs.length-1];if(r&&r.k===x.k)r.t+=x.t;else runs.push({t:x.t,k:x.k});});
      var tw=0;runs.forEach(function(r){r.w=c.measureText(r.t).width;tw+=r.w;});
      var x0=FR.al==='left'?bx:bx+bw/2-tw/2;
      runs.forEach(function(r){c.fillStyle=r.k||dc;c.fillText(r.t,x0,top+i*lh);x0+=r.w;});
    }
    c.restore();
  }
  function drawScene(c,W,H,vid,preview,t){
    c.setTransform(1,0,0,1,0,0);
    if(ytPlain){var sf=st.fit,sz=B.zoom,spx=B.px,spy=B.py;st.fit='fit';B.zoom=1;B.px=0;B.py=0;try{drawBase(c,W,H,vid);}finally{st.fit=sf;B.zoom=sz;B.px=spx;B.py=spy;}
      var ls=plainLogo?ytLogoStr():0,lg=LOGO.wh;if(ls>0&&lg){var lw=W*0.16,lh=lw*lg.naturalHeight/lg.naturalWidth;c.save();c.globalAlpha=ls/100;c.drawImage(lg,(W-lw)/2,(H-lh)/2,lw,lh);c.restore();}
      return;}
    var banner=st.fmt==='banner';
    if(banner){var kx=W/FR.W,ky=H/FR.H,a=FR.area;if(FR.bg==='grad'){var gg=c.createLinearGradient(0,0,W*0.35,H);gg.addColorStop(0,'#03003a');gg.addColorStop(0.5,'#0a0098');gg.addColorStop(1,'#1a00ee');c.fillStyle=gg;}else c.fillStyle='#fff';c.fillRect(0,0,W,H);if(SP.on)drawSplit(c,W,H,vid,preview);else drawBase(c,W,H,vid,{x:a.x*kx,y:a.y*ky,w:a.w*kx,h:a.h*ky});}
    else if(SP.on)drawSplit(c,W,H,vid,preview);else drawBase(c,W,H,vid);
    if(!banner&&stripOn)drawStrip(c,W,H,t);
    L.forEach(function(l){drawLayer(c,l,W,H,t);});
    if(banner){if(FR.img)c.drawImage(FR.img,0,0,W,H);drawTab(c,W,H);drawHeadline(c,W,H,preview);if(preview&&hmove)boxGuide(c,W,H);}
    if(preview&&sel){var l=get(sel),b=l&&visible(l,t)&&box(l,W,H,t);if(b){c.save();c.translate(b.cx,b.cy);c.rotate(b.v.r*Math.PI/180);c.strokeStyle='#16d8e6';c.lineWidth=Math.max(2,W/170);c.setLineDash([W/55,W/80]);c.strokeRect(-b.w/2,-b.h/2,b.w,b.h);c.setLineDash([]);
      var hr=W/26;c.beginPath();c.arc(b.w/2,b.h/2,hr,0,Math.PI*2);c.fillStyle='#16d8e6';c.fill();c.fillStyle='#001417';c.font='800 '+Math.round(hr*1.25)+'px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText('⤡',b.w/2,b.h/2+hr*0.05);c.restore();}}
  }
  function draw(){if(!cv)return;drawScene(ctx,cv.width,cv.height,null,true,T);}

  /* pictures-in-picture: keep each little video at the right moment */
  function pipWant(l,t){var pd=l.el.duration||1;return (((t-l.t0)%pd)+pd)%pd;}
  function pipList(){if(ytPlain)return [];var a=L.filter(function(l){return l.type==='pip'&&l.el;});if(SP.on&&SP.v&&SP.v.el&&!SP.turns)a.push(SP.v);if(SP.on&&SP.lay===3&&SP3.v&&SP3.v.el)a.push(SP3.v);return a;}
  function syncPips(t,play){
    pipList().forEach(function(l){if(l.type!=='pip'||!l.el)return;var v=l.el;
      if(!visible(l,t)){if(play&&!v.paused)try{v.pause();}catch(e){}return;}
      var w=pipWant(l,t);
      if(play){if(v.paused){try{var p=v.play();if(p&&p.catch)p.catch(function(){});}catch(e){}}if(Math.abs(v.currentTime-w)>0.35)try{v.currentTime=w;}catch(e){}}
      else{if(Math.abs(v.currentTime-w)>0.04)try{v.currentTime=w;}catch(e){}}});
  }
  function pausePips(){pipList().forEach(function(l){try{l.el.pause();}catch(e){}});}
  function updTime(){var e=$('vs-time');if(e)e.textContent=fmt(T)+' / '+fmt(B.dur)+(PH?' · video 2':(nextOn()?' + '+fmt(NEXT.meta.dur):''));}
  function setScroll(){var sc=$('vs-tls');if(!sc)return;sc.scrollLeft=T*st.pps;lastSet=sc.scrollLeft;}
  var stallAt=0,stallT=-1,stallWarned=false;
  function loop(){
    raf=0;if(!playing)return;
    if(spPlayEnd&&B.el.currentTime>=spPlayEnd){setPlaying(false);return;}
    if(B.el.currentTime!==stallT){stallT=B.el.currentTime;stallAt=Date.now();}
    else if(Date.now()-stallAt>6000&&!stallWarned){stallWarned=true;toast('The video is not moving. This phone may be too busy or the format is not supported. Close other apps, or try an MP4 (H.264).','error');}
    var c=B.el.currentTime;if(c>=B.end-0.03&&seqNext()){if(playing)raf=requestAnimationFrame(loop);return;}
    if(c>=B.end-0.03||c<B.start-0.3){B.el.currentTime=B.start;c=B.start;}
    var cu0=cutAt(c);if(cu0){if(cu0.b>=B.end-0.03){B.el.currentTime=B.start;c=B.start;}else{B.el.currentTime=cu0.b;c=cu0.b;}}
    T=c;syncPips(T,true);muPlay();draw();updTime();setScroll();raf=requestAnimationFrame(loop);
  }
  // phones decode video more reliably when the element is part of the page (kept invisible)
  function hold(v){try{var h=document.getElementById('vs-hold');if(!h){h=document.createElement('div');h.id='vs-hold';h.style.cssText='position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:.02;pointer-events:none;z-index:-1';(document.body||document.documentElement).appendChild(h);}if(v.parentNode!==h)h.appendChild(v);}catch(e){}return v;}
  function unhold(v){try{if(v&&v.parentNode)v.parentNode.removeChild(v);}catch(e){}}
  function setPlaying(on){
    if(!on&&PH)leavePh2();
    if(!on)spPlayEnd=0;
    if(on&&!B.el){toast('Add your video first.','error');return;}
    playing=on;var b=$('vs-play');if(b)b.innerHTML=sym(on?'pause':'play',30);b.setAttribute('aria-label',on?'Pause':'Play');
    if(!B.el)return;
    if(on){B.el.muted=!st.snd;B.el.volume=1;if(T<B.start||T>=B.end-0.05)T=B.start;B.el.currentTime=T;var vEl=B.el,p=vEl.play();if(p&&p.catch)p.catch(function(){
        var fail=function(){if(playing){playing=false;var bb=$('vs-play');if(bb){bb.innerHTML=sym('play',30);bb.setAttribute('aria-label','Play');}toast('This phone cannot play this video in the editor. You can still edit and Export it, or try an MP4 (H.264) video.','error');}};
        if(!vEl.muted){vEl.muted=true;var p2=vEl.play();if(p2&&p2.catch)p2.catch(fail);toast('Sound was blocked by the browser. Tap Play again for sound.','error');}else fail();});
      stallAt=Date.now();stallT=B.el.currentTime;stallWarned=false;muUnlock();muPlay();if(!raf)raf=requestAnimationFrame(loop);}
    else{B.el.pause();pausePips();syncPips(T,false);muPlay();}
  }
  function seek(t){if(PH)leavePh2();T=clamp(t,0,B.dur||0);muPlay();if(B.el)try{B.el.currentTime=T;}catch(e){}syncPips(T,false);draw();updTime();setScroll();toolbar();}

  /* ---------- layers ---------- */
  function get(id){for(var i=0;i<L.length;i++)if(L[i].id===id)return L[i];return null;}
  var NAMES={logo:'Logo',text:'Text',img:'Photo',pip:'Video'},COLS={logo:'#7c5cff',text:'#e08a00',img:'#1f9d6b',pip:'#d6457a'},ICONS={logo:'ti-star',text:'ti-typography',img:'ti-photo',pip:'ti-picture-in-picture'};
  function addLayer(o){
    if(!B.el){toast('Add your video first.','error');return null;}
    var l=Object.assign({id:++idc,x:.5,y:.5,w:30,r:0,o:100,rd:0,key:false,kc:'#00ff00',kt:30,kf:[],t0:clamp(T,0,B.dur),t1:B.dur},o);
    if(l.t1-l.t0<0.5)l.t0=Math.max(0,l.t1-1);
    L.push(l);clipSel=false;sel=l.id;panel=(l.type==='text'||l.type==='pip'||l.type==='img');renderTL();toolbar();sheet();draw();return l;
  }
  function deleteSel(){var l=sel&&get(sel);if(!l)return;if(l.type==='pip'&&l.el){try{l.el.pause();URL.revokeObjectURL(l.url);}catch(e){}}L=L.filter(function(x){return x!==l;});sel=null;panel=false;renderTL();toolbar();sheet();draw();}
  function moveZ(d){var l=sel&&get(sel);if(!l)return;var i=L.indexOf(l),j=i+d;if(j<0||j>=L.length)return;L.splice(i,1);L.splice(j,0,l);renderTL();draw();toast(d>0?'Brought forward.':'Sent back.');}

  /* ---------- timeline ---------- */
  function padPx(){var sc=$('vs-tls');return Math.floor((sc?sc.clientWidth:320)/2);}
  function renderTL(){
    var tli=$('vs-tli');if(!tli)return;var pps=st.pps,pad=padPx(),dur=B.dur||0,w=Math.max(10,dur*pps),html='';
    tli.style.width=(pad*2+w)+'px';
    var stepS=60,ticks='',STEPS=[1,2,5,10,15,30,60,120,300,600,1200,1800,3600];for(var si=0;si<STEPS.length;si++){if(STEPS[si]*pps>=58){stepS=STEPS[si];break;}}
    for(var s=0;s<=dur;s+=stepS)ticks+='<i style="left:'+(pad+s*pps)+'px"></i><b style="left:'+(pad+s*pps)+'px">'+Math.floor(s/60)+':'+('0'+Math.floor(s%60)).slice(-2)+'</b>';
    html+='<div class="rul">'+ticks+'</div>';
    if(B.el){
      html+='<div class="clip'+(clipSel?' sel':'')+'" id="vs-clip" style="margin-left:'+pad+'px;width:'+w+'px"><canvas id="vs-th" width="2000" height="104"></canvas>'+
        cutsIn().map(function(c){return '<div class="cutx" style="left:'+(c.a*pps)+'px;width:'+((c.b-c.a)*pps)+'px"></div>';}).join('')+(cutMark!==null?'<div class="cmk" style="left:'+(cutMark*pps)+'px"></div>':'')+'<div class="dim" style="left:0;width:'+(B.start*pps)+'px"></div><div class="dim" style="left:'+(B.end*pps)+'px;right:0"></div>'+
        '<div class="hd" id="vs-hs" style="left:'+(B.start*pps-(B.start>0?0:0))+'px">‹</div><div class="hd" id="vs-he" style="left:'+(B.end*pps-30)+'px">›</div></div>';
    }else html+='<div class="clip" style="margin-left:'+pad+'px;width:'+Math.max(200,pad)+'px;display:flex;align-items:center;justify-content:center;color:#7d8491;font-size:.75rem">Your video</div>';
    for(var i=L.length-1;i>=0;i--){var l=L[i],left=pad+l.t0*pps,bw=Math.max(24,(l.t1-l.t0)*pps),kfs='';
      l.kf.forEach(function(k){kfs+='<div class="kf" style="left:'+(pad+k.t*pps)+'px"></div>';});
      html+='<div class="row">'+kfs+'<div class="bar'+(l.id===sel?' sel':'')+'" data-id="'+l.id+'" style="left:'+left+'px;width:'+bw+'px;background:'+COLS[l.type]+'"><div class="e l" data-e="l"></div><span class="bi">'+sym(ICONS[l.type],14)+'</span>'+NAMES[l.type]+'<div class="e r" data-e="r"></div></div></div>';}
    if(B.el)MUS.forEach(function(m,mi){if(m.base!==B)return;m.t1=Math.min(m.t1,B.dur);if(m.t0>m.t1-0.3)m.t0=Math.max(0,m.t1-0.3);var mpl=pad+m.t0*pps,mpw=Math.max(24,(m.t1-m.t0)*pps);
      html+='<div class="row"><div class="bar'+(muSel&&m===MU?' sel':'')+'" data-mu="'+(mi+1)+'" style="left:'+mpl+'px;width:'+mpw+'px;background:linear-gradient(90deg,#ff7a18,#e1306c)"><div class="e l" data-e="l"></div><span class="bi">'+sym('ti-music',14)+'</span>'+muEsc(m.title)+'<div class="e r" data-e="r"></div></div></div>';});
    tli.innerHTML=html;
    if(B.el)paintThumbs();
    setScroll();
  }
  function paintThumbs(){var c=$('vs-th');if(c&&thumb)c.getContext('2d').drawImage(thumb,0,0);}
  async function buildThumbs(){
    thumb=document.createElement('canvas');thumb.width=2000;thumb.height=104;var x=thumb.getContext('2d');x.fillStyle='#2a2e36';x.fillRect(0,0,2000,104);
    await new Promise(function(r){setTimeout(r,isPhone()?1200:200);});var tv=hold(document.createElement('video'));tv.muted=true;tv.playsInline=true;tv.setAttribute('playsinline','');tv.preload='auto';tv.src=B.url;
    try{await new Promise(function(res,rej){tv.onloadeddata=res;tv.onerror=rej;setTimeout(res,4000);});}catch(e){return;}
    var n=(isWeak()||isPhone())?12:40,tw=2000/n,url=B.url;
    for(var i=0;i<n&&B.url===url;i++){
      while(playing&&B.url===url)await new Promise(function(r){setTimeout(r,400);});
      await new Promise(function(res){var d=false,f=function(){if(d)return;d=true;tv.removeEventListener('seeked',f);res();};tv.addEventListener('seeked',f);setTimeout(f,1500);try{tv.currentTime=Math.min(B.dur-0.05,(i+0.5)*B.dur/n);}catch(e){f();}});
      try{var s=Math.max(tw/tv.videoWidth,104/tv.videoHeight),dw=tv.videoWidth*s,dh=tv.videoHeight*s;x.save();x.beginPath();x.rect(i*tw,0,tw,104);x.clip();x.drawImage(tv,i*tw+(tw-dw)/2,(104-dh)/2,dw,dh);x.restore();}catch(e){}
      if(i%4===3)paintThumbs();
    }
    paintThumbs();tv.removeAttribute('src');try{tv.load();}catch(e){}unhold(tv);
  }
  // dragging the clip ends (trim) and the layer bars (when it shows, and for how long)
  function tlPointer(){
    var tli=$('vs-tli'),mode=null,x0=0,s0=0,e0=0,o0=0,l=null;
    tli.addEventListener('pointerdown',function(ev){
      var t=ev.target,bar=t.closest&&t.closest('.bar');
      if(!(bar&&bar.getAttribute('data-mu')))muSel=false;
      if(bar&&bar.getAttribute('data-mu')){MU=MUS[+bar.getAttribute('data-mu')-1];if(!MU)return;muSel=true;clipSel=false;sel=null;panel=false;var de=t.getAttribute&&t.getAttribute('data-e');mode=de==='l'?'ms':de==='r'?'me':'mm';x0=ev.clientX;s0=MU.t0;e0=MU.t1;o0=MU.off;renderTL();toolbar();sheet();draw();}
      else if(t.id==='vs-hs'||t.id==='vs-he'){clipSel=true;sel=null;mode=t.id==='vs-hs'?'ts':'te';x0=ev.clientX;s0=B.start;e0=B.end;setPlaying(false);}
      else if(bar){l=get(+bar.getAttribute('data-id'));if(!l)return;clipSel=false;sel=l.id;mode=t.getAttribute&&t.getAttribute('data-e')==='l'?'ls':t.getAttribute&&t.getAttribute('data-e')==='r'?'le':'lm';x0=ev.clientX;s0=l.t0;e0=l.t1;renderTL();toolbar();sheet();draw();}
      else return;
      try{t.setPointerCapture(ev.pointerId);}catch(e){}ev.preventDefault();
      drag={t:t};
    });
    tli.addEventListener('pointermove',function(ev){
      if(!mode)return;var dt=(ev.clientX-x0)/st.pps;
      if(mode==='ts'){B.start=clamp(s0+dt,0,B.end-0.5);}
      else if(mode==='te'){B.end=clamp(e0+dt,B.start+0.5,B.dur);}
      else if(mode==='mm'||mode==='ms'||mode==='me'){
        if(mode==='mm'){var mlen=e0-s0,ma=clamp(s0+dt,0,B.dur-mlen);MU.t0=ma;MU.t1=ma+mlen;}
        else if(mode==='ms'){var d2=clamp(dt,-Math.min(s0,o0),(e0-0.3)-s0);MU.t0=s0+d2;MU.off=o0+d2;MU.t1=e0;}
        else MU.t1=clamp(e0+dt,MU.t0+0.3,Math.min(B.dur,MU.t0+(MU.dur-MU.off)));
        if(MU.t1>MU.t0+(MU.dur-MU.off))MU.t1=MU.t0+(MU.dur-MU.off);
      }
      else if(l){
        if(mode==='lm'){var len=e0-s0,a=clamp(s0+dt,0,B.dur-len);l.t0=a;l.t1=a+len;}
        else if(mode==='ls')l.t0=clamp(s0+dt,0,l.t1-0.3);
        else if(mode==='le')l.t1=clamp(e0+dt,l.t0+0.3,B.dur);
      }
      renderTL();draw();
    });
    function up(){if((mode==='mm'||mode==='ms'||mode==='me')&&MU&&MU.aud&&!MU.aud.paused)MU.aud.pause();if(mode==='ts'){seek(B.start);}if(mode==='te'){seek(Math.max(B.start,B.end-0.05));}mode=null;l=null;drag=null;}
    tli.addEventListener('pointerup',up);tli.addEventListener('pointercancel',up);
    tli.addEventListener('click',function(ev){var t=ev.target;if(!B.el)return;if(t.closest&&t.closest('.bar'))return;if(t.id==='vs-hs'||t.id==='vs-he')return;
      if(t.closest&&t.closest('#vs-clip')){clipSel=true;sel=null;panel=false;hsheet=false;bsheet=false;renderTL();toolbar();sheet();draw();}});
    $('vs-tls').addEventListener('scroll',function(){
      var sc=$('vs-tls');if(!B.el)return;if(Math.abs(sc.scrollLeft-lastSet)<2)return;
      if(playing)setPlaying(false);T=clamp(sc.scrollLeft/st.pps,0,B.dur);try{B.el.currentTime=T;}catch(e){}syncPips(T,false);draw();updTime();toolbar();if(panel)syncSheetValues();
    },{passive:true});
  }

  /* ---------- toolbar and the bottom sheet ---------- */
  function tbBtn(id,icon,label,on,dis){return '<button id="'+id+'" class="'+(on?'on':'')+'"'+(dis?' disabled':'')+'><i>'+sym(icon)+'</i>'+label+'</button>';}
  function toolbar(){
    var tb=$('vs-tb');if(!tb)return;var l=sel&&get(sel),h='';
    if(muSel&&MU&&!l){tb.innerHTML=tbBtn('tb-mdone','ti-chevron-left','Back')+tbBtn('tb-mchg','ti-music',MUS.length<MUMAX?'Add another song':'Songs: '+MUMAX+' of '+MUMAX,false,MUS.length>=MUMAX)+tbBtn('tb-mfit','ti-aspect-ratio','Fit to video')+tbBtn('tb-mdel','ti-trash','Remove song');return;}
    if(clipSel&&!l){
      h=tbBtn('tb-cdone','ti-chevron-left','Back')+tbBtn('tb-cc1','ti-scissors',cutMark===null?'Cut from here':'Cut starts '+fmt(cutMark),cutMark!==null)+tbBtn('tb-cc2','ti-scissors','Cut to here',false,cutMark===null)+tbBtn('tb-cundo','ti-arrow-back-up','Undo cut',false,!CUTS.length)+tbBtn('tb-cs','ti-cut','Start here')+tbBtn('tb-ce','ti-cut','End here')+tbBtn('tb-cfull','ti-reset','Full video')+tbBtn('tb-fit','ti-aspect-ratio',st.fit==='fill'?'Fill':'Fit all')+tbBtn('tb-snd',st.snd?'ti-volume':'ti-volume-off',st.snd?'Sound on':'Sound off',!st.snd);
    }else if(l){
      var hasK=!!kfAt(l,T);
      h=tbBtn('tb-done','ti-chevron-left','Back')+tbBtn('tb-edit','ti-adjustments','Edit',panel)+tbBtn('tb-kf','ti-diamond'+(hasK?'-filled':''),hasK?'Remove key':'Keyframe',hasK||l.kf.length>0)+
        ((l.type==='img'||l.type==='pip')?tbBtn('tb-key','ti-wand','Remove BG',l.key):'')+(l.type==='logo'?tbBtn('tb-lcol','ti-palette','Logo colour'):'')+
        tbBtn('tb-fwd','ti-arrow-bar-up','Forward')+tbBtn('tb-bwd','ti-arrow-bar-down','Back layer')+tbBtn('tb-del','ti-trash','Delete');
    }else{
      h=tbBtn('tb-vid','ti-video','Video')+tbBtn('tb-join','ti-video',NEXT?'Change video 2':'Add video after',!!NEXT,!B.el||B.img)+(NEXT?tbBtn('tb-unjoin','ti-x','Remove video 2'):'')+tbBtn('tb-cutm','ti-scissors','Cut out',CUTS.length>0,!B.el)+tbBtn('tb-logo','ti-star','Logo',false,!B.el)+tbBtn('tb-text','ti-typography','Text',false,!B.el)+tbBtn('tb-img','ti-photo','Photo',false,!B.el)+tbBtn('tb-pip','ti-picture-in-picture','Overlay',false,!B.el)+
        (st.fmt==='banner'?tbBtn('tb-head','ti-heading','Headline',hsheet)+tbBtn('tb-hmv','ti-arrows-move',hmove?'Done':'Move headline',hmove)+(hmove&&st.ban==='mine'?tbBtn('tb-hrs','ti-restore','Reset spot',false):''):'')+tbBtn('tb-ban','ti-frame',st.fmt==='banner'?'Banner: '+bname(banOf(st.ban)):'Banner off',st.fmt==='banner')+tbBtn('tb-sp','ti-layout-columns','Split screen',spsheet||SP.on,!B.el)+tbBtn('tb-split','ti-cut','Auto-split',ssheet,!B.el)+tbBtn('tb-q','ti-adjustments',fastMode()?'Speed: Fast':'Speed: Best',fastMode())+tbBtn('tb-fit','ti-aspect-ratio',st.fit==='fill'?'Fill':'Fit all',false,!B.el)+tbBtn('tb-snd',st.snd?'ti-volume':'ti-volume-off',st.snd?'Sound on':'Sound off',!st.snd)+(st.fmt!=='banner'?tbBtn('tb-strip','ti-layout-sidebar',stripOn?'Side strip: On':'Side strip: Off',stripOn,!B.el):'')+tbBtn('tb-yta','ti-brand-youtube',ytAuto?'YouTube copy: On':'YouTube copy: Off',ytAuto,!B.el)+tbBtn('tb-songs','ti-music','Songs');
    }
    tb.innerHTML=h;
  }
  function syncCropSheet(){var z=$('sh-z');if(z)z.value=Math.round((B.zoom||1)*100);}
  function syncSheetValues(){
    var l=sel&&get(sel);if(!l||!panel)return;var v=evalL(l,T);
    [['sh-w','w'],['sh-r','r'],['sh-o','o']].forEach(function(p){var e=$(p[0]);if(e)e.value=v[p[1]];});
  }
  function sheet(){
    var sh=$('vs-sheet'),l=sel&&get(sel);if(!sh)return;sh.style.maxHeight='';
    if(muSel&&MU&&!l){muSheet(sh);return;}
    if(clipSel&&!l){
      sh.innerHTML='<div style="color:#c5cad3;font-size:.8rem;margin-bottom:.2rem">Drag the picture to choose what shows. Pinch or use Zoom.</div><div class="sl"><span>Zoom</span><input type="range" id="sh-z" min="100" max="400" value="'+Math.round((B.zoom||1)*100)+'"></div><button class="btn2" id="sh-zr" style="margin-top:.2rem">Reset crop</button>';
      sh.style.display='';$('sh-z').addEventListener('input',function(e){B.zoom=+e.target.value/100;draw();});$('sh-zr').onclick=function(){B.zoom=1;B.px=0;B.py=0;syncCropSheet();draw();};sizeCv();return;
    }
    if(spsheet&&!l){
      var sel0=SP.lay===3?('3'+SP.big+(SP.vbig?'1':'0')):(SP.dir==='h'?(SP.vfirst?'hv':'hp'):(SP.vfirst?'vv':'vp')),inp='width:100%;padding:.6rem .7rem;border-radius:12px;background:#0b0d11;color:#eceff4;border:1px solid #303642;font-size:1rem',cur=spCur(),V=B.img?'Photo 1':'Video';
      var opts=[['hv',V+' left · Picture right'],['hp','Picture left · '+V+' right'],['vv',V+' top · Picture bottom'],['vp','Picture top · '+V+' bottom'],
        ['3l1','3 parts: '+V+' LONG on left · 2 squares on right'],['3l0','3 parts: Picture LONG on left · '+V+' + 1 square on right'],
        ['3r1','3 parts: '+V+' LONG on right · 2 squares on left'],['3r0','3 parts: Picture LONG on right · '+V+' + 1 square on left'],
        ['3t1','3 parts: '+V+' LONG on top · 2 squares below'],['3t0','3 parts: Picture LONG on top · '+V+' + 1 square below'],
        ['3b1','3 parts: '+V+' LONG at bottom · 2 squares on top'],['3b0','3 parts: Picture LONG at bottom · '+V+' + 1 square on top']];
      var has=function(m){return !!(m.img||m.v);};
      sh.innerHTML='<div style="color:#c5cad3;font-size:.8rem;margin-bottom:.3rem">Split screen: put 2 or 3 pictures / videos on one screen. Drag the white line to resize.</div><div class="sl" style="display:block"><select id="sp-l" style="'+inp+'">'+
        opts.map(function(o){return '<option value="'+o[0]+'"'+(o[0]===sel0?' selected':'')+'>'+o[1]+'</option>';}).join('')+
        '</select></div><div class="sl"><span>Move divider</span><input type="range" id="sp-p" min="15" max="85" value="'+SP.pos+'"></div>'+
        (SP.lay===3?'<div style="display:flex;gap:.5rem;margin:.3rem 0"><button class="pill" id="sp-t2" style="flex:1;'+(SP.edit===0?'outline:2px solid #16d8e6':'')+'">'+(has(SP)?'Picture 2 ✓':'Picture 2')+'</button><button class="pill" id="sp-t3" style="flex:1;'+(SP.edit===1?'outline:2px solid #16d8e6':'')+'">'+(has(SP3)?'Picture 3 ✓':'Picture 3')+'</button></div>':'')+
        '<div class="sl"><span>Crop: zoom</span><input type="range" id="sp-z" min="100" max="300" value="'+Math.round((cur.zoom||1)*100)+'"></div><div class="sl"><span>Crop: left / right</span><input type="range" id="sp-x" min="-100" max="100" value="'+Math.round((cur.px||0)*100)+'"></div><div class="sl"><span>Crop: up / down</span><input type="range" id="sp-y" min="-100" max="100" value="'+Math.round((cur.py||0)*100)+'"></div>'+
        (SP.lay===2&&SP.v&&B.el&&!B.img?'<label style="display:flex;gap:.5rem;align-items:center;margin:.5rem 0;font-size:.85rem;color:#eceff4"><input type="checkbox" id="sp-turns" '+(SP.turns?'checked':'')+'> Take turns: play the first video, it stops, then the second plays (joined when you export)</label>':'')+
        '<div style="display:flex;gap:.5rem;margin-top:.4rem"><button class="pill" id="sp-pic" style="flex:1">'+(has(cur)?'Change '+(SP.lay===3?(SP.edit===1?'picture 3':'picture 2'):'picture / video'):'Choose '+(SP.lay===3?(SP.edit===1?'picture 3':'picture 2'):'picture / video'))+'</button><button class="pill" id="sp-off" style="flex:1">Turn off</button></div><input type="file" id="sp-f" accept="image/*,video/*" style="display:none">';
      sh.style.display='';
      $('sp-l').addEventListener('change',function(e){var v=e.target.value;
        if(v.charAt(0)==='3'){SP.lay=3;SP.big=v.charAt(1);SP.vbig=v.charAt(2)==='1';SP.dir=(SP.big==='l'||SP.big==='r')?'h':'v';if(SP.pos===50)SP.pos=55;}
        else{SP.lay=2;SP.edit=0;SP.dir=v.charAt(0)==='h'?'h':'v';SP.vfirst=v.charAt(1)==='v';}
        sheet();sizeCv();draw();});
      if(SP.lay===3){$('sp-t2').onclick=function(){SP.edit=0;sheet();};$('sp-t3').onclick=function(){SP.edit=1;sheet();};}
      $('sp-p').addEventListener('input',function(e){SP.pos=+e.target.value;draw();});
      $('sp-z').addEventListener('input',function(e){spCur().zoom=+e.target.value/100;draw();});$('sp-x').addEventListener('input',function(e){spCur().px=+e.target.value/100;draw();});$('sp-y').addEventListener('input',function(e){spCur().py=+e.target.value/100;draw();});
      if($('sp-turns'))$('sp-turns').onchange=function(){SP.turns=this.checked;
        if(SP.turns){SP.fitBak=st.fit;st.fit='fill';try{SP.v.el.pause();SP.v.el.currentTime=0.05;}catch(x){}toast('Take turns is ON. Play shows the first video, then the second. Export saves them one after the other.','success');}
        else{if(SP.fitBak)st.fit=SP.fitBak;SP.fitBak=null;}
        toolbar();draw();};
      $('sp-pic').onclick=function(){$('sp-f').click();};
      $('sp-f').addEventListener('change',function(e){var f=e.target.files&&e.target.files[0];if(!f)return;var m=spCur();
        if(/^video\//.test(f.type)){var vv=document.createElement('video');vv.muted=true;vv.loop=true;vv.playsInline=true;vv.preload='auto';vv.setAttribute('playsinline','');vv.onloadeddata=function(){if(m.v&&m.v.el){try{m.v.el.pause();URL.revokeObjectURL(m.v.url);}catch(x){}}m.v={type:'pip',el:vv,url:vv.src,t0:0,t1:1e9};m.img=null;m.zoom=1;m.px=0;m.py=0;SP.on=true;try{vv.currentTime=0.05;}catch(x){}sheet();toolbar();draw();vv.onseeked=function(){draw();};};vv.onerror=function(){toast('Could not open that video.','error');};vv.src=URL.createObjectURL(f);return;}
        var im=new Image();im.onload=function(){if(m.v){try{m.v.el.pause();}catch(x){}m.v=null;}m.img=im;m.zoom=1;m.px=0;m.py=0;SP.on=true;sheet();toolbar();draw();};im.onerror=function(){toast('Could not open that picture.','error');};im.src=URL.createObjectURL(f);});
      $('sp-off').onclick=function(){try{if(SP.v&&SP.v.el)SP.v.el.pause();if(SP3.v&&SP3.v.el)SP3.v.el.pause();}catch(x){}SP.on=false;spsheet=false;toolbar();sheet();sizeCv();draw();};
      sizeCv();return;
    }
    if(ssheet&&!l){splitSheet(sh);return;}
    if(bsheet&&!l){
      sh.innerHTML='<div class="sl" style="display:block"><span style="display:block;margin-bottom:.3rem">Choose the banner</span><select id="sh-bn" style="width:100%;padding:.6rem .7rem;border-radius:12px;background:#0b0d11;color:#eceff4;border:1px solid #303642;font-size:1rem">'+BANS.filter(function(b){return !(BR()&&b.id==='quote');}).map(function(b){return '<option value="'+b.id+'"'+(st.fmt==='banner'&&st.ban===b.id?' selected':'')+'>'+bname(b)+'</option>';}).join('')+'<option value="off"'+(st.fmt!=='banner'?' selected':'')+'>No banner (full video)</option></select></div>';
      sh.style.display='';$('sh-bn').addEventListener('change',function(e){var v=e.target.value;bsheet=false;if(v==='off'){st.fmt='9:16';hsheet=false;}else{st.fmt='banner';setBanner(v);if(banOf(v).tab||banOf(v).nc)hsheet=true;}$('vs-fmt').textContent=FLAB[st.fmt];toolbar();sheet();sizeCv();draw();if(st.fmt==='banner'&&B.el&&!L.some(function(x){return x.type==='logo';})){}});sizeCv();return;
    }
    if(hsheet&&!l&&st.fmt==='banner'){
      sh.innerHTML='<textarea id="sh-h" rows="3" maxlength="'+(FR.nc?300:140)+'" spellcheck="true" autocorrect="on" autocapitalize="sentences" lang="sw" placeholder="Type your headline">'+st.head.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</textarea>'+'<div id="hc-row" style="display:flex;gap:.4rem;align-items:center;flex-wrap:wrap;margin:.45rem 0"><span style="font-size:.8rem;opacity:.75;width:100%">Select words in the headline, then tap a color:</span>'+HCOL.map(function(k){return '<button type="button" class="hc-b" data-c="'+k[0]+'" title="'+k[1]+'" style="width:2.1rem;height:2.1rem;border-radius:50%;border:2px solid #fff;background:'+(k[0]||'#ffffff')+';padding:0"></button>';}).join('')+'<input type="color" id="hc-custom" value="#ff2d2d" title="Other color" style="width:2.4rem;height:2.1rem;padding:0;border:0;background:none"></div>'+'<div class="sl"><span>Headline size</span><input type="range" id="sh-hs" min="40" max="100" value="'+st.headSize+'"></div>'+(FR.tab?'<input type="text" id="sh-tab" maxlength="26" placeholder="Pink label (e.g. FOOTBALL STARS)" value="'+String(st.tab||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;')+'" style="margin-top:.4rem;width:100%;padding:.6rem .7rem;border-radius:12px;background:#0b0d11;color:#eceff4;border:1px solid #303642;font-size:1rem">':'');
      sh.style.display='';(function(){var ta=$('sh-h'),sel=[0,0];
        function keep(){if(document.activeElement===ta)sel=[ta.selectionStart,ta.selectionEnd];}
        ['select','keyup','mouseup','touchend','input','blur'].forEach(function(ev){ta.addEventListener(ev,keep);});
        document.addEventListener('selectionchange',keep);
        ta.addEventListener('input',function(e){
          var o=st.head,n=e.target.value,oc=(st.headColT===o)?st.headCols:[],p=0;
          while(p<o.length&&p<n.length&&o[p]===n[p])p++;
          var q=0;while(q<o.length-p&&q<n.length-p&&o[o.length-1-q]===n[n.length-1-q])q++;
          var fill=p>0?(oc[p-1]||null):null,mid=[];for(var i=p;i<n.length-q;i++)mid.push(fill);
          st.headCols=oc.slice(0,p).concat(mid,oc.slice(o.length-q,o.length));
          while(st.headCols.length<n.length)st.headCols.push(null);
          st.head=n;st.headColT=n;draw();
        });
        function apply(col){
          var a=sel[0],b=sel[1];
          if(a===b){toast('First select the words you want to color','error');return;}
          if(st.headColT!==st.head){st.headCols=[];st.headColT=st.head;}
          for(var i=a;i<b;i++)st.headCols[i]=col||null;
          draw();ta.focus();try{ta.setSelectionRange(a,b);}catch(x){}
        }
        sh.querySelectorAll('.hc-b').forEach(function(btn){
          btn.addEventListener('mousedown',function(e){e.preventDefault();});
          btn.addEventListener('click',function(){apply(btn.getAttribute('data-c'));});
        });
        var cc=$('hc-custom');cc.addEventListener('mousedown',function(){keep();});cc.addEventListener('change',function(){apply(cc.value);});
      })();$('sh-hs').addEventListener('input',function(e){st.headSize=+e.target.value;draw();});if($('sh-tab'))$('sh-tab').addEventListener('input',function(e){st.tab=e.target.value;draw();});sizeCv();return;
    }
    if(!l||!panel){sh.style.display='none';sh.innerHTML='';sizeCv();return;}
    var v=evalL(l,T),h='';
    if(l.type==='text')h+='<textarea id="sh-t" rows="2" maxlength="120" placeholder="Type your text">'+String(l.t).replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</textarea><div class="sl"><label>Text <input type="color" id="sh-tc" value="'+l.c+'"></label><label>Box <input type="color" id="sh-tb" value="'+l.bc+'"></label><label><input type="checkbox" id="sh-tbon" '+(l.bg?'checked':'')+'> Box</label></div>';
    h+='<div class="sl"><span>Size</span><input type="range" id="sh-w" min="3" max="250" value="'+v.w+'"></div><div class="sl"><span>Turn</span><input type="range" id="sh-r" min="-180" max="180" value="'+v.r+'"></div><div class="sl"><span>Strength</span><input type="range" id="sh-o" min="10" max="100" value="'+v.o+'"></div>';
    if(l.type!=='text')h+='<div class="sl"><span>Round</span><input type="range" id="sh-rd" min="0" max="50" value="'+l.rd+'"></div>';
    if((l.type==='img'||l.type==='pip')&&l.key)h+='<div class="sl"><label>Background colour <input type="color" id="sh-kc" value="'+l.kc+'"></label></div><div class="sl"><span>How much</span><input type="range" id="sh-kt" min="5" max="80" value="'+l.kt+'"></div>';
    h+='<div style="color:#7d8491;font-size:.72rem;margin-top:.3rem">'+(l.kf.length?'Keyframes on: changes you make at the playhead are saved as keyframes.':'Tip: tap Keyframe, move the playhead, then change size or position to animate.')+'</div>';
    sh.innerHTML=h;sh.style.display='';
    function on(id,fn){var e=$(id);if(e)e.addEventListener('input',fn);}
    on('sh-w',function(e){setProp(l,'w',+e.target.value);renderTL();draw();});on('sh-r',function(e){setProp(l,'r',+e.target.value);draw();});on('sh-o',function(e){setProp(l,'o',+e.target.value);draw();});
    on('sh-rd',function(e){l.rd=+e.target.value;draw();});on('sh-t',function(e){l.t=e.target.value;draw();});on('sh-tc',function(e){l.c=e.target.value;draw();});on('sh-tb',function(e){l.bc=e.target.value;draw();});
    on('sh-tbon',function(e){l.bg=e.target.checked;draw();});on('sh-kc',function(e){l.kc=e.target.value;draw();});on('sh-kt',function(e){l.kt=+e.target.value;draw();});
    sizeCv();
  }

  /* ---------- wiring ---------- */
  function pos(e){var r=cv.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};}
  function hit(p){var W=cv.width,H=cv.height;
    for(var i=L.length-1;i>=0;i--){var l=L[i];if(!visible(l,T))continue;var b=box(l,W,H,T);if(!b)continue;
      var dx=p.x*W-b.cx,dy=p.y*H-b.cy,a=-b.v.r*Math.PI/180,rx=dx*Math.cos(a)-dy*Math.sin(a),ry=dx*Math.sin(a)+dy*Math.cos(a);
      if(Math.abs(rx)<=b.w/2&&Math.abs(ry)<=b.h/2)return l;}return null;}
  function pickFile(id){$(id).click();}
  function wire(){
    $('vs-x').onclick=close;
    $('vs-st').onclick=openStories;
    $('vs-fmt').onclick=function(){st.fmt=FMTS[(FMTS.indexOf(st.fmt)+1)%FMTS.length];this.textContent=FLAB[st.fmt];if(st.fmt!=='banner')bsheet=false;toolbar();sheet();sizeCv();draw();};
    $('vs-first').onclick=function(){pickFile('vs-fv');};
    $('vs-play').onclick=function(){setPlaying(!playing);};
    $('vs-zi').onclick=function(){st.pps=clamp(st.pps*1.5,.5,300);renderTL();setScroll();};
    $('vs-zo').onclick=function(){st.pps=clamp(st.pps/1.5,.5,300);renderTL();setScroll();};
    $('vs-exp').onclick=function(){if(PH)leavePh2();if(turnsOn())makeTurns();else if(nextOn())makeJoin();else make(0);};
    $('vs-q').onclick=showQueue;
    function spdLab(){var b=$('vs-spd');if(b)b.textContent=fastMode()?'⚡ Fast':'★ Best';}
    spdLab();$('vs-spd').onclick=function(){var nf=!fastMode();try{localStorage.setItem('vs_q',nf?'fast':'best');}catch(e){}spdLab();toolbar();toast(nf?'Fast: smaller video (720 wide), saves quicker on weak phones.':'Best: full size video, takes longer to save.','success');};
    $('vs-fv').onchange=function(e){loadBase(e.target.files[0]);e.target.value='';};
    $('vs-fj').onchange=function(e){var f=e.target.files[0];e.target.value='';if(f)joinVideo(f);};
    $('vs-fi').onchange=function(e){var f=e.target.files[0];e.target.value='';if(!f)return;if(!/^image\//.test(f.type)){toast('Choose an image file.','error');return;}
      var im=new Image();im.onload=function(){addLayer({type:'img',el:im,w:40,y:.3,t1:Math.min(B.dur,T+4)});};im.onerror=function(){toast('That photo could not be opened.','error');};im.src=URL.createObjectURL(f);};
    $('vs-fp').onchange=function(e){var f=e.target.files[0];e.target.value='';if(!f)return;
      var u=URL.createObjectURL(f),v=document.createElement('video');v.muted=true;v.loop=true;v.playsInline=true;v.preload='auto';v.setAttribute('playsinline','');
      v.onloadeddata=function(){v.currentTime=0.05;addLayer({type:'pip',el:v,url:u,w:42,x:.72,y:.3,rd:12,t1:Math.min(B.dur,T+Math.max(2,v.duration||2))});};
      v.onseeked=function(){draw();};v.onerror=function(){toast('That video could not be opened in the browser. Try an MP4.','error');};v.src=u;};
    $('vs-tb').addEventListener('click',function(e){
      var b=e.target.closest('button');if(!b||b.disabled)return;var id=b.id,l=sel&&get(sel);
      if(id==='tb-songs'||id==='tb-mchg'){openSongs();return;}
      if(id==='tb-mfit'){if(MU){muFit(MU);renderTL();toast('Song now fits the video.','success');}return;}
      if(id==='tb-mdone'){muSel=false;renderTL();toolbar();sheet();draw();return;}
      if(id==='tb-mdel'){muDrop();renderTL();toolbar();sheet();draw();toast('Song removed.','success');return;}
      if(id==='tb-join'){pickFile('vs-fj');return;}
      if(id==='tb-unjoin'){dropNext();toast('Video 2 removed.','success');toolbar();updTime();return;}
      if(id==='tb-vid'||id==='tb-first')pickFile('vs-fv');
      else if(id==='tb-logo')addLayer({type:'logo',col:false,w:24,x:.8,y:.08,t0:0,t1:B.dur});
      else if(id==='tb-text')addLayer({type:'text',t:'YOUR TEXT',c:'#ffffff',bc:'#2065fe',bg:true,w:70,y:.82,t1:Math.min(B.dur,T+4)});
      else if(id==='tb-img')pickFile('vs-fi');else if(id==='tb-pip')pickFile('vs-fp');
      else if(id==='tb-cutm'){clipSel=true;renderTL();toolbar();sheet();toast('Move the playhead to where the unwanted part STARTS, then tap “Cut from here”.','success');}
      else if(id==='tb-cc1'){cutMark=T;renderTL();toolbar();toast('Now move to where the unwanted part ENDS and tap “Cut to here”.','success');}
      else if(id==='tb-cc2'){var ca=Math.min(cutMark,T),cb2=Math.max(cutMark,T);if(cb2-ca<0.3){toast('That part is too short. Move the playhead further.','error');return;}CUTS.push({a:ca,b:cb2});cutMark=null;renderTL();toolbar();toast('Removed '+(cb2-ca).toFixed(1)+' s. The video now skips it.','success');}
      else if(id==='tb-cundo'){CUTS.pop();cutMark=null;renderTL();toolbar();toast('Last cut undone.','success');}
      else if(id==='tb-cdone'){clipSel=false;renderTL();toolbar();sheet();}
      else if(id==='tb-cs'){if(T>B.end-0.5){toast('Move the playhead earlier than the end.','error');return;}B.start=Math.max(0,T);renderTL();toast('Video now starts here.');}
      else if(id==='tb-ce'){if(T<B.start+0.5){toast('Move the playhead later than the start.','error');return;}B.end=Math.min(B.dur,T);renderTL();seek(Math.max(B.start,B.end-0.05));toast('Video now ends here.');}
      else if(id==='tb-cfull'){CUTS=[];cutMark=null;B.start=0;B.end=B.dur;renderTL();toast('Whole video restored.');}
      else if(id==='tb-ban'){if(st.fmt!=='banner'){st.fmt='banner';setBanner(st.ban);$('vs-fmt').textContent=FLAB[st.fmt];}bsheet=!bsheet;hsheet=false;ssheet=false;spsheet=false;toolbar();sheet();sizeCv();draw();}
      else if(id==='tb-hmv'){hmove=!hmove;if(hmove){sel=null;panel=false;clipSel=false;hsheet=false;bsheet=false;toast('Drag the headline box. Drag the round handle to resize.','success');}toolbar();sheet();draw();}
      else if(id==='tb-hrs'){var bb0=banOf('mine').box0;if(bb0){FR.box.x=bb0.x;FR.box.y=bb0.y;FR.box.w=bb0.w;FR.box.h=bb0.h;saveBox();draw();}}
      else if(id==='tb-head'){hsheet=!hsheet;bsheet=false;ssheet=false;spsheet=false;toolbar();sheet();}
      else if(id==='tb-q'){var nf=!fastMode();try{localStorage.setItem('vs_q',nf?'fast':'best');}catch(e){}toolbar();var sb2=$('vs-spd');if(sb2)sb2.textContent=nf?'⚡ Fast':'★ Best';toast(nf?'Fast: smaller video (720 wide), saves quicker on weak phones.':'Best: full size video, takes longer to save.','success');}
      else if(id==='tb-sp'){spsheet=!spsheet;if(spsheet)SP.on=true;ssheet=false;hsheet=false;bsheet=false;toolbar();sheet();sizeCv();draw();}
      else if(id==='tb-split'){ssheet=!ssheet;hsheet=false;bsheet=false;spsheet=false;toolbar();sheet();}
      else if(id==='tb-fit'){st.fit=st.fit==='fill'?'fit':'fill';toolbar();draw();}
      else if(id==='tb-strip'){stripOn=!stripOn;try{localStorage.setItem('vs_strip',stripOn?'1':'0');}catch(e){}toolbar();draw();}
      else if(id==='tb-yta'){ytAuto=!ytAuto;try{localStorage.setItem('vs_yt_auto',ytAuto?'1':'0');}catch(e){}toolbar();toast(ytAuto?'Every time you save, a landscape copy for YouTube is made too.':'No YouTube copy will be made.','success');}
      else if(id==='tb-snd'){st.snd=!st.snd;if(B.el&&playing)B.el.muted=!st.snd;toolbar();toast(st.snd?'The video\'s sound will be kept.':'The new video will have no sound.');}
      else if(id==='tb-done'){hsheet=false;bsheet=false;ssheet=false;spsheet=false;sel=null;panel=false;renderTL();toolbar();sheet();draw();}
      else if(id==='tb-edit'){panel=!panel;toolbar();sheet();}
      else if(id==='tb-kf')toggleKf();
      else if(id==='tb-key'&&l){l.key=!l.key;panel=true;toolbar();sheet();draw();}
      else if(id==='tb-lcol'&&l){l.col=!l.col;draw();}
      else if(id==='tb-fwd')moveZ(1);else if(id==='tb-bwd')moveZ(-1);else if(id==='tb-del')deleteSel();
    });
    function areaW(){var W=cv.width;return st.fmt==='banner'?FR.area.w*W/FR.W:W;}
    function areaH(){var H=cv.height;return st.fmt==='banner'?FR.area.h*H/FR.H:H;}
    function onHandle(l,p){var b=box(l,cv.width,cv.height,T);if(!b)return false;var a=b.v.r*Math.PI/180,hx=b.cx+(b.w/2*Math.cos(a)-b.h/2*Math.sin(a)),hy=b.cy+(b.w/2*Math.sin(a)+b.h/2*Math.cos(a));
      return Math.hypot(p.x*cv.width-hx,p.y*cv.height-hy)<=cv.width/12;}
    function two(){var k=Object.keys(ptrs);if(k.length<2)return null;var a=ptrs[k[0]],b=ptrs[k[1]];return {d:Math.hypot(a.x-b.x,a.y-b.y)||1,a:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI};}
    cv.addEventListener('pointerdown',function(e){var p=pos(e);ptrs[e.pointerId]={x:e.clientX,y:e.clientY};try{cv.setPointerCapture(e.pointerId);}catch(x){}
      if(hmove&&st.fmt==='banner'){var bb=FR.box,qx=p.x*FR.W,qy=p.y*FR.H;hdrag={mode:Math.hypot(qx-(bb.x+bb.w),qy-(bb.y+bb.h))<=FR.W*0.06?'size':'move',x0:qx,y0:qy,b:{x:bb.x,y:bb.y,w:bb.w,h:bb.h}};e.preventDefault();return;}
      var cur=sel&&get(sel);
      if(SP.on&&!cur){var Rr=spBase(cv.width,cv.height),qq=spRects(Rr),dv=SP.dir==='h'?Math.abs(p.x*cv.width-qq.line.x):Math.abs(p.y*cv.height-qq.line.y);
        if(dv<=cv.width*0.07){drag={div:true};e.preventDefault();return;}}
      if(clipSel&&!cur&&B.el){
        if(Object.keys(ptrs).length===2){var t3=two();gest={crop:true,d:t3.d,z:B.zoom||1};drag=null;e.preventDefault();return;}
        if(!hit(p)){drag={crop:true,x0:p.x,y0:p.y,px:B.px||0,py:B.py||0};e.preventDefault();return;}
      }
      if(Object.keys(ptrs).length===2&&cur){var t2=two(),v0=evalL(cur,T);gest={id:cur.id,d:t2.d,a:t2.a,w:v0.w,r:v0.r};drag=null;e.preventDefault();return;}
      if(cur&&visible(cur,T)&&onHandle(cur,p)){var v1=evalL(cur,T);drag={id:cur.id,scale:true,w:v1.w,x0:p.x,y0:p.y,cx:v1.x,cy:v1.y};e.preventDefault();return;}
      var l=hit(p);if(!l){if(sel){sel=null;panel=false;renderTL();toolbar();sheet();draw();}return;}
      if(sel!==l.id){hsheet=false;bsheet=false;clipSel=false;sel=l.id;renderTL();toolbar();sheet();}var v=evalL(l,T);drag={id:l.id,dx:v.x-p.x,dy:v.y-p.y};draw();e.preventDefault();});
    cv.addEventListener('pointermove',function(e){
      if(hdrag){var pm2=pos(e),dx=pm2.x*FR.W-hdrag.x0,dy=pm2.y*FR.H-hdrag.y0,b0=hdrag.b,bx=FR.box;if(hdrag.mode==='move'){bx.x=clamp(b0.x+dx,0,FR.W-bx.w);bx.y=clamp(b0.y+dy,0,FR.H-bx.h);}else{bx.w=clamp(b0.w+dx,FR.W*0.12,FR.W-bx.x);bx.h=clamp(b0.h+dy,FR.H*0.03,FR.H-bx.y);}draw();return;}
      if(ptrs[e.pointerId]){ptrs[e.pointerId]={x:e.clientX,y:e.clientY};}
      if(drag&&drag.div){var Rm=spBase(cv.width,cv.height),pm=pos(e);var fr=SP.dir==='h'?(pm.x*cv.width-Rm.x)/Rm.w:(pm.y*cv.height-Rm.y)/Rm.h;if(SP.lay===3&&(SP.big==='r'||SP.big==='b'))fr=1-fr;SP.pos=clamp(Math.round(fr*100),15,85);var spp=$('sp-p');if(spp)spp.value=SP.pos;draw();return;}
      if(gest&&gest.crop){var t4=two();if(t4){B.zoom=clamp(gest.z*t4.d/gest.d,1,4);syncCropSheet();draw();}return;}
      if(drag&&drag.crop){B.px=drag.px+(pos(e).x-drag.x0)*cv.width/areaW();B.py=drag.py+(pos(e).y-drag.y0)*cv.height/areaH();draw();return;}
      if(gest){var l=get(gest.id),t2=two();if(l&&t2){setProp(l,'w',clamp(gest.w*t2.d/gest.d,3,250));setProp(l,'r',Math.round(clamp(gest.r+(t2.a-gest.a),-180,180)));syncSheetValues();draw();}return;}
      if(!drag||!drag.id)return;var l2=get(drag.id),p=pos(e);if(!l2)return;
      if(drag.scale){var W=cv.width,H=cv.height,d0=Math.hypot((drag.x0-drag.cx)*W,(drag.y0-drag.cy)*H)||1,d1=Math.hypot((p.x-drag.cx)*W,(p.y-drag.cy)*H);setProp(l2,'w',clamp(drag.w*d1/d0,3,250));syncSheetValues();draw();return;}
      setProp(l2,'x',clamp(p.x+drag.dx,0,1));setProp(l2,'y',clamp(p.y+drag.dy,0,1));draw();});
    var endD=function(e){delete ptrs[e.pointerId];if(hdrag){hdrag=null;saveBox();}if(gest&&Object.keys(ptrs).length<2){gest=null;renderTL();}if(drag&&(drag.crop||drag.div)){drag=null;}if(drag&&drag.id&&!Object.keys(ptrs).length){drag=null;renderTL();}};cv.addEventListener('pointerup',endD);cv.addEventListener('pointercancel',endD);
    cv.style.touchAction='none';
    tlPointer();
  }
  function loadPic(file){
    var url=URL.createObjectURL(file),im=new Image();
    im.pause=function(){};im.play=function(){return Promise.resolve();};im.readyState=4;im.paused=true;im.currentTime=0;
    im.onload=function(){
      setPlaying(false);if(B.url)URL.revokeObjectURL(B.url);if(B.el&&B.el.tagName==='VIDEO')unhold(B.el);
      B={zoom:1,px:0,py:0,file:file,url:url,el:im,w:im.naturalWidth,h:im.naturalHeight,dur:5,start:0,end:5,img:true};
      st.pps=90;T=0;document.body.classList.add('vs-pic');$('vs-empty').style.display='none';thumb=null;
      L=L.filter(function(x){return x.type!=='logo'||!x.auto;});CUTS=[];renderTL();toolbar();updTime();
      if(st.fmt==='banner'&&!L.some(function(x){return x.type==='logo';})){var lg=addLayer({type:'logo',auto:true,col:false,w:20,x:.14,y:.60,t0:0,t1:B.dur});sel=null;panel=false;renderTL();toolbar();sheet();}
      draw();
    };
    im.onerror=function(){URL.revokeObjectURL(url);toast('This picture could not be opened.','error');};im.src=url;
  }
  // Add another video AFTER the current one: both are re-encoded plainly and joined into one video that you keep editing.
  function loadMeta(file){return new Promise(function(res,rej){
    var url=URL.createObjectURL(file),v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.setAttribute('playsinline','');hold(v);
    v.onloadedmetadata=function(){if(!isFinite(v.duration)||v.duration<0.5){rej(new Error('short'));return;}
      v.onseeked=null;res({zoom:1,px:0,py:0,file:file,url:url,el:v,w:v.videoWidth,h:v.videoHeight,dur:v.duration,start:0,end:v.duration});};
    v.onerror=function(){rej(new Error('open'));};v.src=url;});}
  // Two videos side by side that take turns: the first plays while the second waits, then the first stops and the second plays.
  async function makeTurns(){
    if(busy||!SP.v||!SP.v.el)return;
    var A=B,Acuts=CUTS,s2=SP.v,o={z:SP.zoom,x:SP.px,y:SP.py,f:SP.vfirst},tr=[],tl=L.map(function(l){return l.t1;}),poster='',ac='aac',fail=null;
    try{setPlaying(false);}catch(e){}
    if(!s2.el.duration||!isFinite(s2.el.duration)){toast('The second video is not ready yet.','error');return;}
    var Bm={zoom:o.z||1,px:o.x||0,py:o.y||0,file:null,url:s2.url||s2.el.src,el:s2.el,w:s2.el.videoWidth,h:s2.el.videoHeight,dur:s2.el.duration,start:0,end:s2.el.duration};
    L.forEach(function(l){if(l.t1!==undefined&&l.t1>=A.dur-0.05)l.t1=1e9;});
    try{
      for(var n=0;n<2;n++){
        var ok=false;
        for(var k=0;k<2&&!ok;k++){
          if(n===0){B=A;CUTS=Acuts;SP.v=s2;SP.zoom=o.z;SP.px=o.x;SP.py=o.y;SP.vfirst=o.f;try{s2.el.pause();}catch(e){}await seekTo(s2.el,0.05);}
          else{B=Bm;CUTS=[];SP.v={type:'pip',el:A.el,url:A.url,t0:1e9,t1:1e9};SP.zoom=A.zoom||1;SP.px=A.px||0;SP.py=A.py||0;SP.vfirst=!o.f;try{A.el.pause();}catch(e){}await seekTo(A.el,Math.max(0,A.end-0.06));}
          batchMode={title:n?'Part 2 of 2 · second video':'Part 1 of 2 · first video',blob:null,raw:true,err:false};cancel=false;
          try{await make(k);}catch(e){}
          B=A;CUTS=Acuts;
          if(batchMode&&batchMode.tracks){tr[n]=batchMode.tracks;ok=true;if(n===0){poster=batchMode.poster||'';ac=batchMode.acodec||'aac';}}
          if(cancel)break;
        }
        if(!ok){fail=cancel?'stopped':'make';break;}
      }
      if(!fail){
        if(tr[0].v.w!==tr[1].v.w||tr[0].v.h!==tr[1].v.h){
          // the two parts must be the same size: redo the larger one in the light setting
          var big=tr[0].v.w*tr[0].v.h>tr[1].v.w*tr[1].v.h?0:1;
          B=big?Bm:A;CUTS=big?[]:Acuts;
          if(big){SP.v={type:'pip',el:A.el,url:A.url,t0:1e9,t1:1e9};SP.zoom=A.zoom||1;SP.px=A.px||0;SP.py=A.py||0;SP.vfirst=!o.f;await seekTo(A.el,Math.max(0,A.end-0.06));}
          else{SP.v=s2;SP.zoom=o.z;SP.px=o.x;SP.py=o.y;SP.vfirst=o.f;await seekTo(s2.el,0.05);}
          batchMode={title:'Matching sizes',blob:null,raw:true,err:false};cancel=false;
          try{await make(1);}catch(e){}
          if(batchMode&&batchMode.tracks)tr[big]=batchMode.tracks;
        }
        var v1=tr[0].v,v2=tr[1].v;if(v1.w!==v2.w||v1.h!==v2.h)throw new Error('size '+v1.w+'x'+v1.h+' '+v2.w+'x'+v2.h);
        var vt={kind:'v',samples:v1.samples.concat(v2.samples),w:v1.w,h:v1.h,desc:v1.desc,ts:v1.ts,dur:(v1.samples.length+v2.samples.length)/(v1.ts/1000)};
        var at=null,a1=tr[0].a,a2=tr[1].a;
        if(a1&&a2&&a1.codec===a2.codec){var tot=0,all=a1.samples.concat(a2.samples);all.forEach(function(x){tot+=x.d;});at={kind:'a',samples:all,codec:a1.codec,desc:a1.desc,ch:a1.ch,sr:a1.sr,ts:a1.ts,pre:a1.pre,dur:tot/a1.sr};}
        else if(a1||a2)toast('One video has no readable sound, so the result has no sound.','error');
        var blob=mux(vt,at);batchMode=null;ytPlain=false;
        showResult(blob,poster,ac);var yb=$('vs-ytbox');if(yb)yb.remove();
      }else toast(fail==='stopped'?'Stopped.':'Could not make the two-video export on this device. Try shorter clips.','error');
    }catch(e){try{console.error('turns',e&&e.message,e&&e.stack);}catch(x){}toast('Could not make the two-video export. Try shorter clips.','error');}
    finally{B=A;CUTS=Acuts;SP.v=s2;SP.zoom=o.z;SP.px=o.x;SP.py=o.y;SP.vfirst=o.f;L.forEach(function(l,i){if(tl[i]!==undefined)l.t1=tl[i];});batchMode=null;cancel=false;try{showProg(false);}catch(e){}try{await seekTo(A.el,A.start);}catch(e){}renderTL();toolbar();try{draw();}catch(e){}}
  }
  /* ---- a second video added after the first: nothing is encoded now; Play shows both one after the other and Export joins them ---- */
  var NEXT=null,PH=null;
  function nextOn(){return !!(NEXT&&NEXT.meta&&NEXT.meta.el&&!B.img);}
  function turnsOn(){return !!(SP.on&&SP.turns&&SP.lay===2&&SP.v&&SP.v.el&&B.el&&!B.img);}
  function hasNext(){return turnsOn()||nextOn();}
  function dropNext(){try{if(NEXT&&NEXT.meta&&NEXT.meta.el){unhold(NEXT.meta.el);if(NEXT.meta.url)URL.revokeObjectURL(NEXT.meta.url);}}catch(e){}NEXT=null;}
  async function joinVideo(file){
    if(busy||!B.el||B.img)return;
    if(!/^video\//.test(file.type)&&!/\.(mp4|mov|webm|m4v)$/i.test(file.name)){toast('Choose a video file.','error');return;}
    var m=null;try{m=await loadMeta(file);}catch(e){toast('The second video could not be opened. Try an MP4.','error');return;}
    dropNext();NEXT={file:file,meta:m};
    toast('Video 2 added after video 1 ('+fmt(m.dur)+'). Press Play to see both. Export joins them.','success');
    toolbar();updTime();
  }
  // preview: when the first video ends, the second one starts (and the first waits), like in the export
  function enterPh2(){
    if(PH)return false;
    if(turnsOn()){
      var s2=SP.v,Bm={zoom:SP.zoom||1,px:SP.px||0,py:SP.py||0,file:null,url:s2.url||s2.el.src,el:s2.el,w:s2.el.videoWidth,h:s2.el.videoHeight,dur:s2.el.duration,start:0,end:s2.el.duration};
      if(!isFinite(Bm.dur))return false;
      PH={A:B,cuts:CUTS,v:SP.v,z:SP.zoom,x:SP.px,y:SP.py,f:SP.vfirst,on:SP.on};
      try{B.el.pause();}catch(e){}
      B=Bm;CUTS=[];SP.v={type:'pip',el:PH.A.el,url:PH.A.url,t0:1e9,t1:1e9};SP.zoom=PH.A.zoom||1;SP.px=PH.A.px||0;SP.py=PH.A.py||0;SP.vfirst=!PH.f;
      try{PH.A.el.currentTime=Math.max(0,PH.A.end-0.06);}catch(e){}
      return true;
    }
    if(nextOn()){
      PH={A:B,cuts:CUTS,on:SP.on,l:L.map(function(l){return [l.t0,l.t1];}),Ad:B.dur};
      try{B.el.pause();}catch(e){}
      L.forEach(function(l){if(l.t1>=PH.Ad-0.05){l.t1=1e9;}else{l.t0=1e9;l.t1=1e9;}});
      B=NEXT.meta;CUTS=[];SP.on=false;
      return true;
    }
    return false;
  }
  function leavePh2(){
    if(!PH)return;var q=PH;PH=null;
    try{B.el.pause();}catch(e){}
    if(q.v){B=q.A;CUTS=q.cuts;SP.v=q.v;SP.zoom=q.z;SP.px=q.x;SP.py=q.y;SP.vfirst=q.f;}
    else{B=q.A;CUTS=q.cuts;SP.on=q.on;L.forEach(function(l,i){if(q.l[i]){l.t0=q.l[i][0];l.t1=q.l[i][1];}});}
    try{B.el.currentTime=B.start;}catch(e){}
    T=B.start;try{renderTL();toolbar();draw();updTime();}catch(e){}
  }
  function seqNext(){ // called by the play loop when the current video reaches its end; true = handled
    if(!PH){
      if(!hasNext()||!enterPh2())return false;
      var e=B.el;e.muted=!st.snd;e.volume=1;try{e.currentTime=B.start;}catch(x){}
      try{var p=e.play();if(p&&p.catch)p.catch(function(){});}catch(x){}
      T=B.start;stallAt=Date.now();stallT=-1;try{renderTL();toolbar();draw();updTime();}catch(x){}
      return true;
    }
    leavePh2();setPlaying(false);draw();return true;
  }
  // Export: first video, then the second, put together without a slow second encoding
  async function makeJoin(){
    if(busy||!NEXT||!NEXT.meta)return;
    if(PH)leavePh2();
    var A=B,Acuts=CUTS,Bm=NEXT.meta,spOn=SP.on,tr=[],poster='',ac='aac',fail=null,lt=L.map(function(l){return [l.t0,l.t1];}),Ad=A.dur;
    try{setPlaying(false);}catch(e){}
    function setPart(n){
      if(n===0){B=A;CUTS=Acuts;SP.on=spOn;L.forEach(function(l,i){l.t0=lt[i][0];l.t1=lt[i][1];});try{A.el.pause();}catch(e){}return seekTo(A.el,A.start);}
      B=Bm;CUTS=[];SP.on=false;L.forEach(function(l,i){l.t0=lt[i][0];l.t1=(lt[i][1]>=Ad-0.05)?1e9:lt[i][1];if(lt[i][1]<Ad-0.05){l.t0=1e9;l.t1=1e9;}});try{Bm.el.pause();}catch(e){}return seekTo(Bm.el,Bm.start);
    }
    try{
      for(var n=0;n<2;n++){
        var ok=false;
        for(var k=0;k<2&&!ok;k++){
          await setPart(n);
          batchMode={title:n?'Part 2 of 2 · second video':'Part 1 of 2 · first video',blob:null,raw:true,err:false};cancel=false;
          try{await make(k);}catch(e){}
          if(batchMode&&batchMode.tracks){tr[n]=batchMode.tracks;ok=true;if(n===0){poster=batchMode.poster||'';ac=batchMode.acodec||'aac';}}
          if(cancel)break;
        }
        if(!ok){fail=cancel?'stopped':'make';break;}
      }
      if(!fail){
        if(tr[0].v.w!==tr[1].v.w||tr[0].v.h!==tr[1].v.h){
          var big=tr[0].v.w*tr[0].v.h>tr[1].v.w*tr[1].v.h?0:1;
          await setPart(big);batchMode={title:'Matching sizes',blob:null,raw:true,err:false};cancel=false;
          try{await make(1);}catch(e){}
          if(batchMode&&batchMode.tracks)tr[big]=batchMode.tracks;
        }
        var v1=tr[0].v,v2=tr[1].v;if(v1.w!==v2.w||v1.h!==v2.h)throw new Error('size '+v1.w+'x'+v1.h+' '+v2.w+'x'+v2.h);
        var vt={kind:'v',samples:v1.samples.concat(v2.samples),w:v1.w,h:v1.h,desc:v1.desc,ts:v1.ts,dur:(v1.samples.length+v2.samples.length)/(v1.ts/1000)};
        var at=null,a1=tr[0].a,a2=tr[1].a;
        if(a1&&a2&&a1.codec===a2.codec){var tot=0,all=a1.samples.concat(a2.samples);all.forEach(function(x){tot+=x.d;});at={kind:'a',samples:all,codec:a1.codec,desc:a1.desc,ch:a1.ch,sr:a1.sr,ts:a1.ts,pre:a1.pre,dur:tot/a1.sr};}
        else if(a1||a2)toast('One of the two videos has no readable sound, so the result has no sound.','error');
        var blob=mux(vt,at);batchMode=null;ytPlain=false;
        showResult(blob,poster,ac);var yb=$('vs-ytbox');if(yb)yb.remove();
      }else toast(fail==='stopped'?'Stopped.':'Could not join the two videos on this device. Try shorter clips.','error');
    }catch(e){try{console.error('join',e&&e.message,e&&e.stack);}catch(x){}toast('Could not join the two videos. Try shorter clips.','error');}
    finally{B=A;CUTS=Acuts;SP.on=spOn;L.forEach(function(l,i){l.t0=lt[i][0];l.t1=lt[i][1];});batchMode=null;cancel=false;try{showProg(false);}catch(e){}try{await seekTo(A.el,A.start);}catch(e){}renderTL();toolbar();try{draw();}catch(e){}}
  }
  /* ===== Football results card (live scores come straight from the internet; nothing is stored) ===== */
  var FBL=[['eng.1','Premier League'],['eng.2','Championship'],['eng.3','League One'],['eng.4','League Two'],['esp.1','La Liga'],['ita.1','Serie A'],['ger.1','Bundesliga'],['fra.1','Ligue 1'],['uefa.champions','Champions League'],['uefa.europa','Europa League'],['uefa.europa.conf','Conference League'],['caf.champions','CAF Champions League'],['caf.confederation','CAF Confederation Cup'],['caf.nations','Africa Cup of Nations'],['ned.1','Eredivisie'],['por.1','Liga Portugal'],['sco.1','Scottish Premiership'],['tur.1','Super Lig'],['sau.1','Saudi Pro League'],['usa.1','MLS'],['bra.1','Brasileirao'],['eng.fa','FA Cup'],['eng.league_cup','Carabao Cup'],['esp.copa_del_rey','Copa del Rey'],['fifa.world','World Cup']];
  var FBA={yanga:'young africans',yng:'young africans',simba:'simba sc',azam:'azam fc',epl:'premier league',nbc:'tanzania premier league',upl:'tanzania premier league',npl:'tanzania premier league',ligi:'tanzania premier league',tanzania:'tanzania premier league',ucl:'champions league',caf:'caf'};
  var FB={list:[],t:0,sel:null,M:null,theme:0,size:'45',imgs:{},tm:0,edited:false,view:'list',loading:false,err:'',route:-1,tok:0,liveOnly:false};
  var FBT=[{a:'#0b1f6b',b:'#1f65fb',g:'#ffd23f',n:'Blue'},{a:'#052e16',b:'#16a34a',g:'#fde047',n:'Green'},{a:'#3b0a12',b:'#dc2626',g:'#fbbf24',n:'Red'},{a:'#1e1042',b:'#7c3aed',g:'#f0abfc',n:'Purple'}];
  var FBR=[function(u){return u;},function(u){return 'https://api.allorigins.win/raw?url='+encodeURIComponent(u);},function(u){return 'https://corsproxy.io/?'+encodeURIComponent(u);},function(u){return 'https://api.codetabs.com/v1/proxy?quest='+encodeURIComponent(u);}];
  function fbFetch(url,ms){return new Promise(function(res){var done=false,t=setTimeout(function(){if(!done){done=true;res(null);}},ms||9000);fetch(url,{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(j){if(!done){done=true;clearTimeout(t);res(j);}}).catch(function(){if(!done){done=true;clearTimeout(t);res(null);}});});}
  async function fbProbe(){
    var pu='https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?limit=1';
    var order=[];if(FB.route>=0)order.push(FB.route);for(var i=0;i<FBR.length;i++)if(order.indexOf(i)<0)order.push(i);
    for(var k=0;k<order.length;k++){var j=await fbFetch(FBR[order[k]](pu),7000);if(j&&j.events!==undefined){FB.route=order[k];return true;}}
    return false;
  }
  function fbGet(u){return fbFetch(FBR[Math.max(0,FB.route)](u),10000);}
  function fbDay(o){var d=new Date(Date.now()+o*86400000);return d.getUTCFullYear()+('0'+(d.getUTCMonth()+1)).slice(-2)+('0'+d.getUTCDate()).slice(-2);}
  function fbDash(o){var d=new Date(Date.now()+o*86400000);return d.getUTCFullYear()+'-'+('0'+(d.getUTCMonth()+1)).slice(-2)+'-'+('0'+d.getUTCDate()).slice(-2);}
  function fbParse(j,lab){var out=[];((j&&j.events)||[]).forEach(function(e){try{var c=e.competitions[0],h=null,a=null;c.competitors.forEach(function(x){if(x.homeAway==='home')h=x;else a=x;});if(!h||!a)return;
    var tp=e.status&&e.status.type||{},stt=tp.state||'pre',goals=[];
    (c.details||[]).forEach(function(d){if(!d.scoringPlay)return;var side=(d.team&&String(d.team.id)===String(h.team.id))?'h':'a',nm=(d.athletesInvolved&&d.athletesInvolved[0]&&d.athletesInvolved[0].displayName)||'';
      goals.push({side:side,name:nm+(d.ownGoal?' (OG)':'')+(d.penaltyKick?' (P)':''),min:(d.clock&&d.clock.displayValue)||''});});
    var tm=function(x){return {name:x.team.displayName||x.team.name||'',abbr:x.team.abbreviation||'',logo:x.team.logo||'',color:x.team.color?('#'+x.team.color):'',score:x.score===undefined?'':String(x.score)};};
    out.push({id:e.id,src:'espn',lg:lab,league:lab,t:Date.parse(e.date),state:stt,detail:tp.shortDetail||'',clock:(e.status&&e.status.displayClock)||'',h:tm(h),a:tm(a),goals:goals});}catch(x){}});return out;}
  async function fbLoad(force){
    if(FB.loading)return;if(!force&&FB.list.length&&Date.now()-FB.t<60000){fbRender();return;}
    FB.loading=true;FB.err='';fbRender();
    var ok=await fbProbe();
    if(!ok){FB.loading=false;FB.err='net';FB.list=[];fbRender();return;}
    var d1=fbDay(-1),d2=fbDay(1),jobs=FBL.map(function(l){return fbGet('https://site.api.espn.com/apis/site/v2/sports/soccer/'+l[0]+'/scoreboard?dates='+d1+'-'+d2+'&limit=100').then(function(j){return fbParse(j,l[1]);});});
    jobs.push(Promise.all([-1,0,1].map(function(o){return fbGet('https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d='+fbDash(o)+'&l=Tanzanian%20Premier%20League');})).then(function(arr){var out=[];
      arr.forEach(function(j){((j&&j.events)||[]).forEach(function(e){var sx=String(e.strStatus||'').toUpperCase(),done=/^(FT|AET|PEN|AOT)/.test(sx),live=/^(1H|2H|HT|ET|LIVE|\d)/.test(sx)&&!done;
        out.push({id:'t'+e.idEvent,src:'tsdb',lg:'NBC Premier League',league:'NBC Premier League',t:Date.parse((e.strTimestamp||'').replace(' ','T')+(/Z|\+/.test(e.strTimestamp||'')?'':'Z'))||Date.now(),state:done?'post':(live?'in':'pre'),detail:sx,clock:e.strProgress||'',
          h:{name:e.strHomeTeam,abbr:'',logo:e.strHomeTeamBadge||'',color:'',score:e.intHomeScore==null?'':String(e.intHomeScore)},a:{name:e.strAwayTeam,abbr:'',logo:e.strAwayTeamBadge||'',color:'',score:e.intAwayScore==null?'':String(e.intAwayScore)},goals:[]});});});return out;}));
    var res=await Promise.all(jobs),all=[];res.forEach(function(r){all=all.concat(r);});
    var seen={};FB.list=all.filter(function(m){var k=m.src+m.id;if(seen[k])return false;seen[k]=1;return true;});FB.t=Date.now();FB.loading=false;
    fbRender();
  }
  function fbNorm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();}
  function fbWhen(t){try{return new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Dar_es_Salaam',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t)).replace(',','')+' EAT';}catch(e){return '';}}
  function fbStatus(m){if(m.state==='in'){var cl=String(m.clock||'').replace(/'$/,'');if(/half|\bht\b/i.test(m.detail)&&!/'/.test(m.detail))return 'HALF TIME';return 'LIVE'+(cl&&cl!=='0'?' '+cl+"'":'');}if(m.state==='post')return 'FULL TIME';return fbWhen(m.t);}
  function fbEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');}
  function fbBadge(t){var u=t.logo?'<img src="'+fbEsc(t.logo)+'" alt="" referrerpolicy="no-referrer" onerror="this.remove()">':'';return '<span class="fbbd">'+u+'<i>'+fbEsc((t.abbr||t.name.replace(/[^A-Za-z]/g,'')).slice(0,3).toUpperCase())+'</i></span>';}
  function fbShow(){
    var q=fbNorm($('fb-q').value),box=$('fb-list');if(!box)return;
    var words=q.split(' ').filter(Boolean).map(function(w){return FBA[w]||w;}).join(' ').split(' ').filter(Boolean);
    var arr=FB.list.filter(function(m){if(FB.liveOnly&&m.state!=='in')return false;if(!words.length)return true;var hay=fbNorm(m.h.name+' '+m.a.name+' '+m.league);return words.every(function(w){return hay.indexOf(w)>=0;});});
    arr.sort(function(x,y){var r=function(m){return m.state==='in'?0:(m.state==='pre'?1:2);};var rx=r(x),ry=r(y);if(rx!==ry)return rx-ry;return rx===2?(y.t-x.t):(x.t-y.t);});
    box.innerHTML='';
    if(FB.loading){box.innerHTML='<div class="fbm"><div class="fbsp"></div>Loading matches…</div>';return;}
    if(FB.err==='net'){box.innerHTML='<div class="fbm">⚠️ Could not reach the live score service from this phone or network.<br>Tap <b>↻ Refresh</b> to try again, or use <b>✍ Add a match by hand</b> below.</div>';return;}
    if(!arr.length){box.innerHTML='<div class="fbm">'+(FB.liveOnly?'No match is live right now.':(FB.list.length?'No match found for “'+fbEsc($('fb-q').value)+'”.':'No matches found.'))+'<br>Tanzanian match? Use <b>✍ Add a match by hand</b> below.</div>';return;}
    var lastL='';
    arr.slice(0,100).forEach(function(m){
      if(m.league!==lastL){lastL=m.league;var hd=document.createElement('div');hd.className='fbh';hd.textContent=m.league;box.appendChild(hd);}
      var row=document.createElement('button');row.type='button';row.className='fbr';var live=m.state==='in';
      row.innerHTML='<div class="fbtm">'+fbBadge(m.h)+'<span>'+fbEsc(m.h.name)+'</span></div><div class="fbmid"><b>'+(m.state==='pre'?'VS':fbEsc(m.h.score+' - '+m.a.score))+'</b><em class="'+(live?'lv':'')+'">'+(live?'<u></u>':'')+fbEsc(fbStatus(m))+'</em></div><div class="fbtm r"><span>'+fbEsc(m.a.name)+'</span>'+fbBadge(m.a)+'</div>';
      row.onclick=function(){fbPick(m);};box.appendChild(row);});
  }
  function fbRender(){if(!$('fb'))return;$('fb-lv').style.display=FB.view==='list'?'':'none';$('fb-cd').style.display=FB.view==='card'?'':'none';$('fb-bar').style.display=FB.view==='card'?'flex':'none';if(FB.view==='list')fbShow();}
  function fbPick(m){FB.sel=m;FB.edited=false;FB.M=fbModel(m);FB.view='card';fbForm();fbRender();fbDrawCard();clearInterval(FB.tm);if(m.src==='espn')FB.tm=setInterval(function(){if(FB.view==='card'&&FB.sel&&!FB.edited&&$('fb'))fbUpdate(true);},60000);}
  function fbModel(m){var hg=[],ag=[];m.goals.forEach(function(g){(g.side==='h'?hg:ag).push((g.name?g.name+' ':'')+g.min);});
    return {league:m.league,home:m.h.name,away:m.a.name,hl:m.h.logo,al:m.a.logo,hc:m.h.color,ac:m.a.color,hab:m.h.abbr,aab:m.a.abbr,hs:m.h.score===''?'0':m.h.score,as:m.a.score===''?'0':m.a.score,state:(m.state==='in'&&/half|\bht\b/i.test(m.detail)&&!/'/.test(m.detail))?'ht':m.state,minute:m.state==='in'?String(m.clock||'').replace(/'$/,''):'',t:m.t,hg:hg.join('\n'),ag:ag.join('\n'),line:''};}
  function fbManual(){FB.sel=null;FB.edited=true;FB.M={league:'NBC Premier League',home:'Young Africans',away:'Simba SC',hl:'',al:'',hc:'',ac:'',hab:'YAN',aab:'SIM',hs:'0',as:'0',state:'in',minute:'1',t:Date.now(),hg:'',ag:'',line:''};FB.view='card';clearInterval(FB.tm);fbForm();fbRender();fbDrawCard();$('fb-det').open=true;}
  async function fbUpdate(quiet){
    var m=FB.sel;if(!m){toast('This match was typed by hand, so there is nothing to update.','error');return;}
    var slug=(FBL.filter(function(l){return l[1]===m.lg;})[0]||[])[0];
    if(slug){var j=await fbGet('https://site.api.espn.com/apis/site/v2/sports/soccer/'+slug+'/scoreboard?dates='+fbDay(-1)+'-'+fbDay(1)+'&limit=100');if(!j){if(!quiet)toast('Could not update. Check your internet.','error');return;}var nl=fbParse(j,m.lg);FB.list=FB.list.filter(function(x){return !(x.src==='espn'&&x.lg===m.lg);}).concat(nl);}
    else{await fbLoad(true);}
    var nm=FB.list.filter(function(x){return x.src===m.src&&x.id===m.id;})[0];if(!nm){if(!quiet)toast('Match not found any more.','error');return;}
    var line=FB.M.line;FB.sel=nm;FB.M=fbModel(nm);FB.M.line=line;FB.edited=false;fbForm();fbDrawCard();if(!quiet)toast('Score updated.','success');
  }
  function fbForm(){
    var M=FB.M,f=$('fb-form');if(!M||!f)return;
    f.innerHTML='<div class="fbg"><label>Home team<input id="fb-hn" value="'+fbEsc(M.home)+'"></label><label>Away team<input id="fb-an" value="'+fbEsc(M.away)+'"></label></div>'+
      '<div class="fbg"><label>Home goals<input id="fb-hs" inputmode="numeric" value="'+fbEsc(M.hs)+'"></label><label>Away goals<input id="fb-as" inputmode="numeric" value="'+fbEsc(M.as)+'"></label></div>'+
      '<div class="fbg"><label>Status<select id="fb-st"><option value="in">LIVE</option><option value="ht">Half time</option><option value="post">Full time</option><option value="pre">Not started</option></select></label><label>Minute (live)<input id="fb-mn" inputmode="numeric" value="'+fbEsc(M.minute)+'"></label></div>'+
      '<label>League / competition<input id="fb-lg" value="'+fbEsc(M.league)+'"></label>'+
      '<div class="fbg"><label>Home scorers (one per line)<textarea id="fb-hg" rows="3">'+fbEsc(M.hg)+'</textarea></label><label>Away scorers (one per line)<textarea id="fb-ag" rows="3">'+fbEsc(M.ag)+'</textarea></label></div>'+
      '<label>Extra line (e.g. YANGA YASHINDA!)<input id="fb-ln" value="'+fbEsc(M.line)+'"></label>';
    $('fb-st').value=M.state;
    var map={'fb-hn':'home','fb-an':'away','fb-hs':'hs','fb-as':'as','fb-mn':'minute','fb-lg':'league','fb-hg':'hg','fb-ag':'ag','fb-ln':'line'};
    Object.keys(map).forEach(function(id){$(id).oninput=function(){FB.M[map[id]]=this.value;FB.edited=true;fbDrawCard();};});
    $('fb-st').onchange=function(){FB.M.state=this.value;FB.edited=true;fbDrawCard();};
  }
  function fbImg(u){return new Promise(function(res){if(!u)return res(null);if(FB.imgs[u]!==undefined)return res(FB.imgs[u]);var im=new Image();im.crossOrigin='anonymous';var done=false,fin=function(v){if(done)return;done=true;FB.imgs[u]=v;res(v);};im.onload=function(){fin(im);};im.onerror=function(){fin(null);};setTimeout(function(){fin(null);},5000);im.src=u;});}
  function fbRR(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}
  function fbFit(c,txt,maxw,fs,wt){var f=fs;do{c.font=wt+' '+f+'px '+HFONT;if(c.measureText(txt).width<=maxw)break;f-=2;}while(f>20);return f;}
  function fbRgba(hex,a){var h=String(hex||'').replace('#','');if(h.length===3)h=h.replace(/(.)/g,'$1$1');if(!/^[0-9a-f]{6}$/i.test(h))return null;return 'rgba('+parseInt(h.slice(0,2),16)+','+parseInt(h.slice(2,4),16)+','+parseInt(h.slice(4,6),16)+','+a+')';}
  async function fbDraw(c,W,H,M,hi,ai,th){
    var P=FBT[th%FBT.length],cx=W/2;
    // base: deep gradient
    var g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,'#04060f');g.addColorStop(0.45,P.a);g.addColorStop(1,'#04060f');c.fillStyle=g;c.fillRect(0,0,W,H);
    // team-colour glows
    var gl=function(x,y,r,col){var rg=c.createRadialGradient(x,y,0,x,y,r);rg.addColorStop(0,col);rg.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=rg;c.fillRect(0,0,W,H);};
    var cy=H*0.525;
    gl(W*0.12,cy,W*0.7,fbRgba(M.hc,0.55)||'rgba(31,101,251,.55)');gl(W*0.88,cy,W*0.7,fbRgba(M.ac,0.55)||fbRgba(P.b,0.55));
    // stadium light beams
    c.save();[0.12,0.34,0.66,0.88].forEach(function(px,i){var lg=c.createLinearGradient(W*px,0,W*(px+(i<2?0.18:-0.18)),H*0.6);lg.addColorStop(0,'rgba(255,255,255,.20)');lg.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=lg;c.beginPath();c.moveTo(W*px-W*0.03,0);c.lineTo(W*px+W*0.03,0);c.lineTo(W*(px+(i<2?0.30:-0.30))+W*0.12,H*0.6);c.lineTo(W*(px+(i<2?0.30:-0.30))-W*0.12,H*0.6);c.closePath();c.fill();});c.restore();
    // pitch lines at the bottom (perspective glow)
    c.save();c.globalAlpha=0.16;c.strokeStyle='#fff';c.lineWidth=5;var py=H*0.72;c.beginPath();c.moveTo(0,py);c.lineTo(W,py);c.stroke();c.beginPath();c.ellipse(cx,py+H*0.12,W*0.3,H*0.06,0,Math.PI,Math.PI*2);c.stroke();c.beginPath();c.moveTo(cx-W*0.5,H);c.lineTo(cx-W*0.12,py);c.moveTo(cx+W*0.5,H);c.lineTo(cx+W*0.12,py);c.stroke();c.restore();
    // dots texture
    c.save();c.globalAlpha=0.05;c.fillStyle='#fff';for(var yy=0;yy<H;yy+=26)for(var xx=((yy/26)%2)*13;xx<W;xx+=26){c.fillRect(xx,yy,2,2);}c.restore();
    // header
    var top=H*0.04;
    if(LOGO.wh){var lw=W*0.19,lh=lw*LOGO.wh.naturalHeight/LOGO.wh.naturalWidth;c.drawImage(LOGO.wh,cx-lw/2,top,lw,lh);top+=lh+H*0.016;}
    var live=M.state==='in',head=live?'LIVE SCORE':(M.state==='post'?'FINAL RESULT':(M.state==='ht'?'HALF TIME':'MATCH DAY'));
    c.textAlign='center';c.textBaseline='middle';c.font='800 '+W*0.034+'px '+HFONT;c.fillStyle=P.g;
    var hdw=c.measureText(head).width,sp=W*0.03;c.fillText(head,cx,top+W*0.02);
    c.fillStyle=P.g;c.fillRect(cx-hdw/2-sp-W*0.08,top+W*0.02-1.5,W*0.08,3);c.fillRect(cx+hdw/2+sp,top+W*0.02-1.5,W*0.08,3);top+=W*0.06;
    // league chip
    var lgt=(M.league||'').toUpperCase(),lf=fbFit(c,lgt,W*0.8,W*0.04,'800');c.font='800 '+lf+'px '+HFONT;var lwid=c.measureText(lgt).width+W*0.08,lh2=lf*1.9;
    fbRR(c,cx-lwid/2,top,lwid,lh2,lh2/2);c.fillStyle='rgba(255,255,255,.12)';c.fill();c.strokeStyle='rgba(255,255,255,.35)';c.lineWidth=2;c.stroke();c.fillStyle='#fff';c.fillText(lgt,cx,top+lh2/2+2);
    // glass scoreboard
    var px=W*0.05,pw=W*0.9,py2=cy-W*0.24,ph=W*0.54;
    c.save();c.shadowColor='rgba(0,0,0,.45)';c.shadowBlur=50;c.shadowOffsetY=18;fbRR(c,px,py2,pw,ph,W*0.06);c.fillStyle='rgba(8,12,30,.55)';c.fill();c.restore();
    var gg=c.createLinearGradient(0,py2,0,py2+ph);gg.addColorStop(0,'rgba(255,255,255,.20)');gg.addColorStop(0.5,'rgba(255,255,255,.05)');gg.addColorStop(1,'rgba(255,255,255,.10)');fbRR(c,px,py2,pw,ph,W*0.06);c.fillStyle=gg;c.fill();c.strokeStyle='rgba(255,255,255,.38)';c.lineWidth=3;c.stroke();
    // status pill on the panel edge
    var stx=live?('LIVE'+(M.minute?" "+String(M.minute).replace(/'/g,'')+"'":'')):(M.state==='ht'?'HALF TIME':(M.state==='post'?'FULL TIME':fbWhen(M.t)));
    var sf=W*0.036;c.font='900 '+sf+'px '+HFONT;var sw=c.measureText(stx).width+W*0.09+(live?W*0.035:0),sh=sf*1.95,sy=py2-sh/2;
    fbRR(c,cx-sw/2,sy,sw,sh,sh/2);var pg=c.createLinearGradient(0,sy,0,sy+sh);if(live){pg.addColorStop(0,'#fb3b64');pg.addColorStop(1,'#be123c');}else if(M.state==='post'){pg.addColorStop(0,'#2a2f3d');pg.addColorStop(1,'#0b0d11');}else{pg.addColorStop(0,P.g);pg.addColorStop(1,'#f59e0b');}c.fillStyle=pg;c.fill();c.strokeStyle='rgba(255,255,255,.5)';c.lineWidth=2;c.stroke();
    c.fillStyle=(M.state==='pre'||M.state==='ht')?'#0b0d11':'#fff';c.font='900 '+sf+'px '+HFONT;c.fillText(stx,cx+(live?W*0.017:0),sy+sh/2+2);if(live){c.beginPath();c.arc(cx-sw/2+W*0.045,sy+sh/2,sf*0.17,0,Math.PI*2);c.fillStyle='#fff';c.fill();}
    // teams
    var R=W*0.115,lx=W*0.2,rx=W*0.8,ty=cy;
    var team=function(x,name,img,ab,col){var ring=fbRgba(col,0.95)||P.b;c.save();c.shadowColor=ring;c.shadowBlur=45;c.beginPath();c.arc(x,ty,R+W*0.012,0,Math.PI*2);c.fillStyle=ring;c.fill();c.restore();c.beginPath();c.arc(x,ty,R,0,Math.PI*2);c.fillStyle='#fff';c.fill();
      if(img){c.save();c.beginPath();c.arc(x,ty,R*0.99,0,Math.PI*2);c.clip();var k=Math.min(R*1.5/img.width,R*1.5/img.height);c.drawImage(img,x-img.width*k/2,ty-img.height*k/2,img.width*k,img.height*k);c.restore();}
      else{c.fillStyle=P.a;c.font='900 '+R*0.6+'px '+HFONT;c.textAlign='center';c.textBaseline='middle';c.fillText((ab||name.replace(/[^A-Za-z]/g,'').slice(0,3)).toUpperCase().slice(0,3),x,ty+3);}
      var nm=name.toUpperCase(),words=nm.split(' '),l1=nm,l2='';if(nm.length>13&&words.length>1){var mid=Math.ceil(words.length/2);l1=words.slice(0,mid).join(' ');l2=words.slice(mid).join(' ');}
      var nf=Math.min(fbFit(c,l1,W*0.36,W*0.046,'900'),l2?fbFit(c,l2,W*0.36,W*0.046,'900'):99);c.font='900 '+nf+'px '+HFONT;c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';c.fillText(l1,x,ty+R+nf*1.35);if(l2)c.fillText(l2,x,ty+R+nf*2.4);};
    team(lx,M.home,hi,M.hab,M.hc);team(rx,M.away,ai,M.aab,M.ac);
    // score
    var showScore=M.state!=='pre',sc=showScore?(String(M.hs||0)+'  -  '+String(M.as||0)):'VS';c.textAlign='center';c.textBaseline='middle';var scf=fbFit(c,sc,W*0.3,W*0.19,'900');c.font='900 '+scf+'px '+HFONT;
    c.save();c.shadowColor=P.g;c.shadowBlur=50;var sg=c.createLinearGradient(0,ty-scf/2,0,ty+scf/2);sg.addColorStop(0,'#ffffff');sg.addColorStop(1,'#cfe0ff');c.fillStyle=sg;c.fillText(sc,cx,ty);c.restore();
    // scorers panel
    var gy=py2+ph+H*0.025,gf=W*0.034,lines=function(t){return String(t||'').split('\n').map(function(s){return s.trim();}).filter(Boolean).slice(0,6);},hl=lines(M.hg),al=lines(M.ag),n=Math.max(hl.length,al.length);
    if(n){var bh=n*gf*1.6+gf*1.2;fbRR(c,px,gy,pw,bh,W*0.04);c.fillStyle='rgba(8,12,30,.5)';c.fill();c.strokeStyle='rgba(255,255,255,.22)';c.lineWidth=2;c.stroke();c.fillStyle='rgba(255,255,255,.25)';c.fillRect(cx-1,gy+gf*0.5,2,bh-gf);
      c.font='700 '+gf+'px '+HFONT;c.fillStyle='#fff';c.textBaseline='middle';
      hl.forEach(function(s,i){c.textAlign='left';c.fillText('⚽ '+s,px+W*0.035,gy+gf*1.1+i*gf*1.6,pw/2-W*0.06);});al.forEach(function(s,i){c.textAlign='right';c.fillText(s+' ⚽',px+pw-W*0.035,gy+gf*1.1+i*gf*1.6,pw/2-W*0.06);});gy+=bh+H*0.02;}
    // extra line
    var ex=(M.line||'').trim().toUpperCase();if(ex){var ef=fbFit(c,ex,W*0.8,W*0.06,'900');c.font='900 '+ef+'px '+HFONT;var ew=Math.min(W*0.92,c.measureText(ex).width+W*0.09),eh=ef*1.9,ey=Math.min(gy+H*0.01,H-H*0.15);fbRR(c,cx-ew/2,ey,ew,eh,eh/2);var eg=c.createLinearGradient(0,ey,0,ey+eh);eg.addColorStop(0,P.g);eg.addColorStop(1,'#f59e0b');c.fillStyle=eg;c.fill();c.fillStyle='#0b0d11';c.textAlign='center';c.textBaseline='middle';c.fillText(ex,cx,ey+eh/2+2);}
    // footer
    c.fillStyle='rgba(255,255,255,.95)';c.textAlign='center';c.textBaseline='middle';c.font='800 '+W*0.034+'px '+HFONT;c.fillText((BR()||'BUZA MEDIA').toUpperCase(),cx,H-H*0.045);
    var fg=c.createLinearGradient(cx-W*0.12,0,cx+W*0.12,0);fg.addColorStop(0,'rgba(255,255,255,0)');fg.addColorStop(0.5,P.g);fg.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=fg;c.fillRect(cx-W*0.12,H-H*0.075,W*0.24,4);
  }
  async function fbDrawCard(){
    var cv2=$('fb-cv');if(!cv2||!FB.M)return;var tok=++FB.tok,W=1080,H=FB.size==='916'?1920:1350;
    var M=FB.M,hi=await fbImg(M.hl),ai=await fbImg(M.al);if(tok!==FB.tok)return;
    cv2.width=W;cv2.height=H;await fbDraw(cv2.getContext('2d'),W,H,M,hi,ai,FB.theme);
  }
  function fbBlob(){return new Promise(function(res){try{$('fb-cv').toBlob(function(b){res(b);},'image/png');}catch(e){res(null);}});}
  function fbName(){var M=FB.M||{};return 'result-'+String((M.home||'home')+'-vs-'+(M.away||'away')).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');}
  var FBCSS='#fb{font-family:Inter,system-ui,sans-serif}#fb *{box-sizing:border-box}#fb .fbhd{display:flex;align-items:center;gap:.6rem;padding:.6rem .8rem;flex:0 0 auto;background:linear-gradient(135deg,#0b1f6b,#1f65fb 60%,#16d8e6);}'+
   '#fb .fbhd b{flex:1;font-size:1.05rem;letter-spacing:.2px}#fb .fbhd button{border:0;border-radius:999px;background:rgba(255,255,255,.2);color:#fff;padding:.5rem .8rem;font-weight:700;backdrop-filter:blur(6px)}'+
   '#fb .fbq{position:relative;margin:.2rem 0 .5rem}#fb .fbq input{width:100%;padding:.85rem 1rem .85rem 2.6rem;border-radius:16px;background:#12151c;color:#eceff4;border:1px solid #2b3340;font-size:1rem;outline:none}#fb .fbq input:focus{border-color:#16d8e6;box-shadow:0 0 0 3px rgba(22,216,230,.18)}#fb .fbq:before{content:"🔍";position:absolute;left:.85rem;top:50%;transform:translateY(-50%);font-size:1rem}'+
   '#fb .fbch{display:flex;gap:.4rem;overflow-x:auto;padding:.15rem 0 .5rem;-webkit-overflow-scrolling:touch}#fb .fbch button{flex:none;border:1px solid #2b3340;background:#171b22;color:#dfe4ec;border-radius:999px;padding:.45rem .8rem;font-weight:700;font-size:.82rem}#fb .fbch button.on{background:#16d8e6;color:#001417;border-color:#16d8e6}'+
   '#fb .fbh{margin:.8rem 0 .25rem;font-size:.72rem;letter-spacing:.12em;text-transform:uppercase;color:#16d8e6;font-weight:800}'+
   '#fb .fbr{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:.4rem;width:100%;text-align:left;background:linear-gradient(180deg,#171b22,#12151c);border:1px solid #262c37;border-radius:18px;padding:.7rem .7rem;margin:.35rem 0;color:#eceff4}#fb .fbr:active{transform:scale(.99);border-color:#16d8e6}'+
   '#fb .fbtm{display:flex;align-items:center;gap:.45rem;font-weight:700;font-size:.86rem;min-width:0}#fb .fbtm>span:not(.fbbd){overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}#fb .fbtm.r{justify-content:flex-end;text-align:right}'+
   '#fb .fbbd{position:relative;flex:none;width:38px;height:38px;border-radius:50%;background:#fff;display:grid;place-items:center;overflow:hidden}#fb .fbbd img{position:absolute;inset:4px;width:30px;height:30px;object-fit:contain}#fb .fbbd i{font-style:normal;font-weight:900;font-size:.7rem;color:#1f65fb}'+
   '#fb .fbmid{text-align:center;min-width:76px}#fb .fbmid b{display:block;font-size:1.15rem;font-weight:900}#fb .fbmid em{display:inline-flex;align-items:center;gap:.25rem;font-style:normal;font-size:.68rem;color:#9aa1ad;font-weight:700}#fb .fbmid em.lv{color:#fb7185}#fb .fbmid u{width:7px;height:7px;border-radius:50%;background:#fb3b64;animation:fbp 1s infinite}@keyframes fbp{50%{opacity:.25}}'+
   '#fb .fbm{padding:1.2rem .6rem;color:#9aa1ad;font-size:.88rem;text-align:center;line-height:1.5}#fb .fbsp{width:26px;height:26px;border-radius:50%;border:3px solid #2b3340;border-top-color:#16d8e6;margin:0 auto .5rem;animation:fbs .8s linear infinite}@keyframes fbs{to{transform:rotate(360deg)}}'+
   '#fb .fbb{border:0;border-radius:14px;padding:.8rem 1rem;background:#1b212b;color:#eceff4;font-weight:800}#fb .fbb.p{background:linear-gradient(135deg,#16d8e6,#1f65fb);color:#001417}#fb .fbg{display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin:.4rem 0}#fb label{display:block;font-size:.72rem;color:#9aa1ad;font-weight:600}#fb label input,#fb label select,#fb label textarea{width:100%;margin-top:.15rem;padding:.55rem .65rem;border-radius:12px;background:#0b0d11;color:#eceff4;border:1px solid #303642;font-size:.95rem}'+
   '#fb details{margin-top:.7rem;background:#12151c;border:1px solid #262c37;border-radius:16px;padding:.1rem .8rem .6rem}#fb summary{padding:.7rem 0;font-weight:800;cursor:pointer}'+
   '#fb .fbbar{position:sticky;bottom:0;display:flex;gap:.5rem;padding:.6rem .8rem calc(.6rem + env(safe-area-inset-bottom));background:linear-gradient(180deg,rgba(14,16,20,0),#0e1014 30%);flex:0 0 auto}#fb .fbbar .fbb{flex:1}';
  function openFootball(){
    var el=$('fb');if(!el){el=document.createElement('div');el.id='fb';
      el.style.cssText='position:absolute;inset:0;z-index:60;background:#0e1014;display:flex;flex-direction:column;overflow:hidden';
      el.innerHTML='<style>'+FBCSS+'</style><div class="fbhd"><button id="fb-x" aria-label="Close">✕</button><b>⚽ Football results</b><button id="fb-rf">↻ Refresh</button></div>'+
        '<div id="fb-lv" style="flex:1;overflow:auto;padding:.7rem .8rem 1rem;-webkit-overflow-scrolling:touch"><div class="fbq"><input id="fb-q" placeholder="Search team or league: Yanga, Zamalek, Arsenal…" autocomplete="off"></div>'+
        '<div class="fbch"><button data-q="live">🔴 Live now</button><button data-q="premier league">🏴 EPL</button><button data-q="tanzania">🇹🇿 NBC / UPL</button><button data-q="champions league">⭐ UCL</button><button data-q="caf">🌍 CAF</button><button data-q="la liga">🇪🇸 La Liga</button><button data-q="serie a">🇮🇹 Serie A</button><button data-q="bundesliga">🇩🇪 Bundesliga</button></div>'+
        '<div id="fb-list"></div><button class="fbb" id="fb-man" style="width:100%;margin-top:.8rem">✍ Add a match by hand (Tanzania league, anything)</button><div class="fbm">Scores come live from the internet. Free sources can be a few minutes late — you can always correct the score yourself.</div></div>'+
        '<div id="fb-cd" style="flex:1;overflow:auto;padding:.7rem .8rem 1rem;display:none;-webkit-overflow-scrolling:touch"><button class="fbb" id="fb-back" style="margin-bottom:.6rem;padding:.55rem .9rem">← Matches</button><canvas id="fb-cv" style="width:100%;max-height:64vh;object-fit:contain;border-radius:16px;background:#000;display:block;margin:0 auto;box-shadow:0 14px 40px rgba(0,0,0,.5)"></canvas>'+
        '<div style="display:flex;gap:.5rem;margin:.7rem 0;align-items:center"><div id="fb-th" style="display:flex;gap:.4rem;flex:1"></div><button class="fbb" id="fb-s45" style="padding:.5rem .8rem">4:5</button><button class="fbb" id="fb-s916" style="padding:.5rem .8rem">9:16</button></div>'+
        '<details id="fb-det"><summary>✏️ Edit score, names, scorers…</summary><div id="fb-form"></div></details></div>'+
        '<div class="fbbar" id="fb-bar" style="display:none"><button class="fbb p" id="fb-dl">⬇ Save</button><button class="fbb" id="fb-up">↻ Score</button><button class="fbb" id="fb-open">🎬 Studio</button></div>';
      ov.appendChild(el);
      $('fb-x').onclick=function(){el.style.display='none';clearInterval(FB.tm);};
      $('fb-rf').onclick=function(){if(FB.view==='card')fbUpdate();else fbLoad(true);};
      $('fb-q').oninput=function(){FB.liveOnly=false;[].forEach.call(el.querySelectorAll('.fbch button'),function(b){b.classList.remove('on');});fbShow();};
      [].forEach.call(el.querySelectorAll('[data-q]'),function(b){b.onclick=function(){var q=b.getAttribute('data-q');[].forEach.call(el.querySelectorAll('.fbch button'),function(x){x.classList.toggle('on',x===b);});if(q==='live'){$('fb-q').value='';FB.liveOnly=true;}else{$('fb-q').value=q;FB.liveOnly=false;}fbShow();};});
      $('fb-man').onclick=fbManual;
      $('fb-back').onclick=function(){FB.view='list';clearInterval(FB.tm);fbRender();};
      var th=$('fb-th');FBT.forEach(function(p,i){var b=document.createElement('button');b.type='button';b.setAttribute('aria-label',p.n);b.style.cssText='width:40px;height:40px;border-radius:50%;border:3px solid transparent;background:linear-gradient(135deg,'+p.a+','+p.b+')';b.onclick=function(){FB.theme=i;[].forEach.call(th.children,function(x,j){x.style.borderColor=j===i?'#fff':'transparent';});fbDrawCard();};th.appendChild(b);});th.children[0].style.borderColor='#fff';
      $('fb-s45').onclick=function(){FB.size='45';fbDrawCard();};$('fb-s916').onclick=function(){FB.size='916';fbDrawCard();};
      $('fb-up').onclick=function(){fbUpdate();};
      $('fb-dl').onclick=async function(){var b=await fbBlob();if(!b){toast('Could not save the picture.','error');return;}var u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=fbName()+'.png';document.body.appendChild(a);a.click();setTimeout(function(){a.remove();URL.revokeObjectURL(u);},1500);toast('Picture saved to your phone.','success');};
      $('fb-open').onclick=async function(){var b=await fbBlob();if(!b){toast('Could not open the picture.','error');return;}el.style.display='none';clearInterval(FB.tm);loadBase(new File([b],fbName()+'.png',{type:'image/png'}));};
    }
    el.style.display='flex';FB.view=FB.view==='card'&&FB.M?'card':'list';fbRender();fbLoad(false);
    if(FB.view==='card')fbDrawCard();
  }
  /* ===== Katuni za Habari: funny Swahili cartoon stories written by Arena AI (key stays on this phone only) ===== */
  var STS={items:[],busy:false,topic:'mix',style:'stick',n:4,last:null};
  var STSTYLES={stick:'STICK FIGURE doodles: black wobbly lines, round heads, simple matchstick bodies, white or pastel plain background, hand-drawn feel',flat:'FLAT colourful cartoon: bold shapes, thick dark outlines, bright African street colours, expressive round faces (NOT 3D, NOT Disney-like)',chalk:'CHALKBOARD drawing: dark green/black board background, white and pastel chalk lines, sketchy',paper:'PAPER-CUT collage: layered flat shapes with slight shadows, warm earthy colours',comic:'Newspaper COMIC style: halftone dots, thick ink lines, limited 3-colour palette'};
  var STTOP={mix:'mchanganyiko wa habari za mtaani, michezo, burudani na maisha ya kila siku Tanzania',sport:'michezo (mpira wa miguu, Yanga, Simba, Taifa Stars, EPL, mashabiki wa mtaani)',ent:'burudani (muziki wa Bongo Fleva, filamu, mitandao ya kijamii, vichekesho, mitindo)',pol:'maisha ya kisiasa na kijamii ya kila siku kwa utani mwepesi (bei za vitu, foleni, umeme, mitandao, uchaguzi wa mtaa) bila kumdhihaki kiongozi, chama wala serikali',street:'maisha ya mtaani (daladala, bodaboda, mama lishe, bei za soko, simu na vocha)'};
  function stKey(){try{return localStorage.getItem('vs_arena_key')||'';}catch(e){return '';}}
  function stGetS(k,d){try{return localStorage.getItem(k)||d;}catch(e){return d;}}
  function stClean(svg){
    try{var d=new DOMParser().parseFromString(svg,'image/svg+xml'),r=d.documentElement;if(!r||r.nodeName.toLowerCase()!=='svg'||d.querySelector('parsererror'))return '';
      var bad=['script','foreignobject','image','use','iframe','audio','video','a','animate','set','style'];
      [].slice.call(r.querySelectorAll('*')).forEach(function(e){if(bad.indexOf(e.nodeName.toLowerCase())>=0){e.remove();return;}[].slice.call(e.attributes).forEach(function(a){var n=a.name.toLowerCase(),v=String(a.value);if(/^on/.test(n)||/^(href|xlink:href)$/.test(n)||/javascript:|url\(\s*['"]?https?:/i.test(v))e.removeAttribute(a.name);});});
      r.setAttribute('xmlns','http://www.w3.org/2000/svg');r.setAttribute('width','400');r.setAttribute('height','400');if(!r.getAttribute('viewBox'))r.setAttribute('viewBox','0 0 400 400');
      return new XMLSerializer().serializeToString(r);}catch(e){return '';}
  }
  function stParse(txt){var a=txt.indexOf('{'),b=txt.lastIndexOf('}');if(a<0||b<a)return null;try{return JSON.parse(txt.slice(a,b+1));}catch(e){return null;}}
  async function stMake(){
    if(STS.busy)return;var key=stKey();if(!key){toast('Weka API key kwanza (⚙ Mipangilio).','error');$('st-set').open=true;return;}
    var heads=$('st-heads').value.trim().slice(0,1500),n=STS.n,sty=STSTYLES[STS.style],base=(stGetS('vs_arena_proxy','')||'https://api.arena.ai').replace(/\/+$/,''),model=stGetS('vs_arena_model','arena-auto');
    var sys='Wewe ni mwandishi wa katuni za vichekesho wa Tanzania. Andika hadithi fupi ya KUCHEKESHA kwa KISWAHILI cha mtaani kinachoeleweka, yenye sehemu '+n+' (panels), kila sehemu ina maelezo mafupi (maneno yasiyozidi 16) na picha ya SVG.\n'+
     'SHERIA: (1) Hadithi iendane na habari zinazovuma Tanzania kuhusu: '+STTOP[STS.topic]+'. (2) Tumia habari zilizotolewa hapa chini ikiwa zipo; kama hazipo, tumia mada zinazojulikana kuvuma mtaani. (3) Utani wa kirafiki tu: usimdhihaki, usimtukane wala kumhusisha na jambo baya kiongozi yeyote, serikali, chama, dini, kabila au mtu halisi; usitumie majina ya watu halisi — tumia wahusika wa kubuni (Mzee Juma, Mama Neema, Bodaboda Baraka n.k.). Majina ya timu (Yanga, Simba) yanaruhusiwa. (4) Mwisho wa hadithi uwe na kicheko (punchline).\n'+
     'PICHA (SVG): kila picha iwe SVG kamili yenye viewBox="0 0 400 400", rangi ya mandhari (rect ya nyuma), wahusika rahisi, STAILI: '+sty+'. Usitumie <script>, <image>, <foreignObject>, <use>, viungo vya nje wala fonti za nje. Usiandike maneno marefu ndani ya SVG (maneno 0-3 tu, kwa mfano "GOOO!"). Picha zisifanane na animation ya kampuni yoyote.\n'+
     'TOA JSON PEKEE (bila maelezo mengine) kwa muundo: {"title":"kichwa cha hadithi","panels":[{"caption":"...","svg":"<svg ...>...</svg>"}]}';
    var user='Tengeneza hadithi mpya. '+(heads?'Habari za leo za kutumia:\n'+heads:'Hakuna habari zilizobandikwa; chagua mada inayovuma.')+'\nSehemu: '+n+'.';
    STS.busy=true;stRender('load');
    try{
      var ctl=new AbortController(),tm=setTimeout(function(){ctl.abort();},120000);
      var r=await fetch(base+'/v1/chat/completions',{method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify({model:model,temperature:0.9,max_tokens:6000,messages:[{role:'system',content:sys},{role:'user',content:user}]})});
      clearTimeout(tm);
      if(!r.ok){var em=r.status===401?'API key si sahihi.':r.status===402?'Akaunti ya Arena haina salio.':r.status===429?'Maombi mengi mno. Subiri kidogo ujaribu tena.':'Hitilafu ya Arena ('+r.status+').';throw new Error(em);}
      var j=await r.json(),txt=(j.choices&&j.choices[0]&&j.choices[0].message&&j.choices[0].message.content)||'';
      if(Array.isArray(txt))txt=txt.map(function(x){return x.text||'';}).join('');
      var o=stParse(String(txt));if(!o||!Array.isArray(o.panels)||!o.panels.length)throw new Error('Jibu halikueleweka. Bonyeza tena kutengeneza.');
      var ps=o.panels.slice(0,8).map(function(p){return {cap:String(p.caption||'').slice(0,160),svg:stClean(String(p.svg||''))};});
      STS.last={title:String(o.title||'Katuni ya Leo').slice(0,80),panels:ps};
      STS.busy=false;stRender('done');
    }catch(e){STS.busy=false;var m=(e&&e.name==='AbortError')?'Imechukua muda mrefu. Jaribu tena.':((e&&e.message==='Failed to fetch')?'Simu imeshindwa kufikia Arena. Huenda kivinjari kimezuia (CORS) au huna intaneti. Angalia "Proxy" kwenye ⚙ Mipangilio.':(e&&e.message)||'Hitilafu.');stRender('err',m);}
  }
  function stRender(mode,msg){
    var out=$('st-out');if(!out)return;out.innerHTML='';var gen=$('st-go');if(gen)gen.disabled=(mode==='load');
    if(mode==='load'){out.innerHTML='<div class="stm"><div class="stsp"></div>Naandika hadithi na kuchora… (hadi dakika 1)</div>';return;}
    if(mode==='err'){out.innerHTML='<div class="stm">⚠️ '+fbEsc(msg)+'</div>';return;}
    if(mode!=='done'||!STS.last)return;
    var L=STS.last,h=document.createElement('div');h.className='stti';h.textContent=L.title;out.appendChild(h);
    L.panels.forEach(function(p,i){var c=document.createElement('div');c.className='stp';var im='';if(p.svg){im='<img alt="" src="'+URL.createObjectURL(new Blob([p.svg],{type:'image/svg+xml'}))+'">';}else im='<div class="stbad">(picha haikupatikana)</div>';c.innerHTML=im+'<p>'+(i+1)+'. '+fbEsc(p.cap)+'</p>';out.appendChild(c);});
    var b=document.createElement('div');b.className='stbar';b.innerHTML='<button class="fbb p" id="st-dl">⬇ Hifadhi picha</button><button class="fbb" id="st-op">🎬 Studio</button><button class="fbb" id="st-re">🔄 Nyingine</button>';out.appendChild(b);
    $('st-dl').onclick=async function(){var bl=await stBlob();if(!bl){toast('Imeshindwa kuhifadhi.','error');return;}var u=URL.createObjectURL(bl),a=document.createElement('a');a.href=u;a.download='katuni-'+Date.now()+'.png';document.body.appendChild(a);a.click();setTimeout(function(){a.remove();URL.revokeObjectURL(u);},1500);toast('Imehifadhiwa kwenye simu.','success');};
    $('st-op').onclick=async function(){var bl=await stBlob();if(!bl){toast('Imeshindwa kufungua.','error');return;}$('st').style.display='none';loadBase(new File([bl],'katuni-'+Date.now()+'.png',{type:'image/png'}));};
    $('st-re').onclick=stMake;
  }
  function stImg(svg){return new Promise(function(res){if(!svg)return res(null);var im=new Image(),u=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));im.onload=function(){res(im);};im.onerror=function(){res(null);};im.src=u;});}
  function stWrap(c,t,maxw){var w=String(t).split(' '),ls=[],cur='';w.forEach(function(x){var tt=cur?cur+' '+x:x;if(c.measureText(tt).width>maxw&&cur){ls.push(cur);cur=x;}else cur=tt;});if(cur)ls.push(cur);return ls;}
  async function stBlob(){
    var L=STS.last;if(!L)return null;var W=1080,pad=40,cw=(W-pad*3)/2,ph=cw,capH=150,rows=Math.ceil(L.panels.length/2),H=200+rows*(ph+capH+pad)+130,cv=document.createElement('canvas');cv.width=W;cv.height=H;var c=cv.getContext('2d');
    var g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,'#0b1f6b');g.addColorStop(1,'#1f65fb');c.fillStyle=g;c.fillRect(0,0,W,H);
    c.textAlign='center';c.textBaseline='middle';c.fillStyle='#fff';var tf=64;c.font='900 '+tf+'px '+HFONT;while(c.measureText(L.title).width>W-120&&tf>30){tf-=3;c.font='900 '+tf+'px '+HFONT;}c.fillText(L.title.toUpperCase(),W/2,100);
    c.fillStyle='#ffd23f';c.fillRect(W/2-90,150,180,6);
    for(var i=0;i<L.panels.length;i++){var p=L.panels[i],col=i%2,row=Math.floor(i/2),x=pad+col*(cw+pad),y=190+row*(ph+capH+pad);
      c.save();c.shadowColor='rgba(0,0,0,.35)';c.shadowBlur=24;c.fillStyle='#fff';fbRR(c,x,y,cw,ph+capH,26);c.fill();c.restore();
      var im=await stImg(p.svg);c.save();fbRR(c,x,y,cw,ph,26);c.clip();if(im)c.drawImage(im,x,y,cw,ph);else{c.fillStyle='#e5e7eb';c.fillRect(x,y,cw,ph);}c.restore();
      c.fillStyle='#ffd23f';c.beginPath();c.arc(x+36,y+36,24,0,Math.PI*2);c.fill();c.fillStyle='#0b1f6b';c.font='900 28px '+HFONT;c.fillText(String(i+1),x+36,y+37);
      c.fillStyle='#0b0d11';c.textAlign='center';var fs=34;c.font='800 '+fs+'px '+HFONT;var ls=stWrap(c,p.cap,cw-40);while(ls.length>3&&fs>22){fs-=3;c.font='800 '+fs+'px '+HFONT;ls=stWrap(c,p.cap,cw-40);}
      ls.slice(0,4).forEach(function(s,k){c.fillText(s,x+cw/2,y+ph+30+k*fs*1.25+(capH-30-Math.min(4,ls.length)*fs*1.25)/2);});}
    c.fillStyle='#fff';c.textAlign='center';c.font='800 34px '+HFONT;c.fillText((BR()||'BUZA MEDIA').toUpperCase()+'  •  POWERED BY DENIS JACKSON',W/2,H-60);
    return new Promise(function(r){try{cv.toBlob(function(b){r(b);},'image/png');}catch(e){r(null);}});
  }
  var STCSS='#st{font-family:Inter,system-ui,sans-serif}#st *{box-sizing:border-box}#st .stm{padding:1.4rem .8rem;color:#9aa1ad;text-align:center;line-height:1.5}#st .stsp{width:28px;height:28px;border-radius:50%;border:3px solid #2b3340;border-top-color:#ffd23f;margin:0 auto .6rem;animation:fbs .8s linear infinite}'+
   '#st .stch{display:flex;gap:.4rem;overflow-x:auto;padding:.2rem 0 .5rem}#st .stch button{flex:none;border:1px solid #2b3340;background:#171b22;color:#dfe4ec;border-radius:999px;padding:.5rem .85rem;font-weight:700;font-size:.85rem}#st .stch button.on{background:#ffd23f;color:#201600;border-color:#ffd23f}'+
   '#st textarea,#st select,#st input{width:100%;padding:.65rem .75rem;border-radius:14px;background:#0b0d11;color:#eceff4;border:1px solid #303642;font-size:.95rem;margin:.25rem 0}#st label{display:block;font-size:.74rem;color:#9aa1ad;font-weight:600;margin-top:.4rem}'+
   '#st .stti{font-weight:900;font-size:1.15rem;margin:.9rem 0 .4rem;color:#ffd23f}#st .stp{background:#171b22;border:1px solid #262c37;border-radius:18px;overflow:hidden;margin:.55rem 0}#st .stp img{display:block;width:100%;aspect-ratio:1;background:#fff}#st .stp p{margin:0;padding:.7rem .85rem;font-weight:700;line-height:1.4}#st .stbad{aspect-ratio:1;display:grid;place-items:center;color:#6b7280;background:#1b212b}'+
   '#st .stbar{display:flex;gap:.5rem;margin:.8rem 0}#st .stbar .fbb{flex:1}#st details{margin-top:.6rem;background:#12151c;border:1px solid #262c37;border-radius:16px;padding:.1rem .8rem .7rem}#st summary{padding:.7rem 0;font-weight:800}';
  function openStories(){
    var el=$('st');if(!el){el=document.createElement('div');el.id='st';
      el.style.cssText='position:absolute;inset:0;z-index:60;background:#0e1014;display:flex;flex-direction:column;overflow:hidden;color:#eceff4';
      el.innerHTML='<style>'+FBCSS.replace(/#fb(?![-\w])/g,'#st')+STCSS+'</style><div class="fbhd" style="background:linear-gradient(135deg,#7c2d12,#f59e0b)"><button id="st-x" aria-label="Funga">✕</button><b>😂 Katuni za Habari</b></div>'+
        '<div style="flex:1;overflow:auto;padding:.8rem;-webkit-overflow-scrolling:touch"><div class="stch" id="st-top"><button data-t="mix" class="on">🔥 Mchanganyiko</button><button data-t="sport">⚽ Michezo</button><button data-t="ent">🎤 Burudani</button><button data-t="pol">🇹🇿 Siasa (utani)</button><button data-t="street">🏙 Mtaani</button></div>'+
        '<label>Habari zinazovuma leo (hiari — bandika vichwa 1-3 vya habari)</label><textarea id="st-heads" rows="3" placeholder="Mfano: Yanga yashinda 3-0 dhidi ya Zamalek… / Bei ya nyanya yapanda…"></textarea>'+
        '<div class="fbg"><label>Staili ya picha<select id="st-sty"><option value="stick">Stick figure</option><option value="flat">Katuni ya rangi</option><option value="chalk">Chalkboard</option><option value="paper">Paper-cut</option><option value="comic">Comic ya gazeti</option></select></label><label>Sehemu<select id="st-n"><option>3</option><option selected>4</option><option>5</option><option>6</option></select></label></div>'+
        '<button class="fbb p" id="st-go" style="width:100%;margin-top:.5rem;background:linear-gradient(135deg,#ffd23f,#f59e0b);color:#201600">✨ Tengeneza hadithi</button>'+
        '<details id="st-set"><summary>⚙ Mipangilio (Arena API key)</summary><label>API key (inahifadhiwa kwenye simu hii tu)</label><input id="st-key" type="password" autocomplete="off" placeholder="sk-arena-…"><label>Modeli</label><input id="st-mod" placeholder="arena-auto"><label>Proxy (hiari, kwa watumiaji wa hali ya juu)</label><input id="st-prx" placeholder="https://api.arena.ai"><button class="fbb" id="st-sv" style="width:100%;margin-top:.5rem">Hifadhi</button></details>'+
        '<div id="st-out"></div><div class="stm" style="font-size:.78rem">AI haioni habari za leo yenyewe — bandika vichwa vya habari ili hadithi iendane na yanayovuma. Hadithi ni za kubuni, za utani wa kirafiki.</div></div>';
      ov.appendChild(el);
      $('st-x').onclick=function(){el.style.display='none';};
      [].forEach.call(el.querySelectorAll('#st-top button'),function(b){b.onclick=function(){STS.topic=b.getAttribute('data-t');[].forEach.call(el.querySelectorAll('#st-top button'),function(x){x.classList.toggle('on',x===b);});};});
      $('st-sty').onchange=function(){STS.style=this.value;};$('st-n').onchange=function(){STS.n=+this.value;};
      $('st-key').value=stKey();$('st-mod').value=stGetS('vs_arena_model','');$('st-prx').value=stGetS('vs_arena_proxy','');
      $('st-sv').onclick=function(){try{localStorage.setItem('vs_arena_key',$('st-key').value.trim());localStorage.setItem('vs_arena_model',$('st-mod').value.trim());localStorage.setItem('vs_arena_proxy',$('st-prx').value.trim());}catch(e){}toast('Imehifadhiwa.','success');$('st-set').open=false;};
      $('st-go').onclick=stMake;
    }
    el.style.display='flex';if(!stKey())$('st-set').open=true;
  }
  function loadBase(file){if(PH)leavePh2();dropNext();
    if(!file)return;
    if(/^image\//.test(file.type)||/\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name)){loadPic(file);return;}
    document.body.classList.remove('vs-pic');
    if(!/^video\//.test(file.type)&&!/\.(mp4|mov|webm|m4v)$/i.test(file.name)){toast('Choose a video file.','error');return;}
    var url=URL.createObjectURL(file),v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.setAttribute('playsinline','');v.setAttribute('webkit-playsinline','');hold(v);
    v.onloadedmetadata=function(){
      if(!isFinite(v.duration)||v.duration<1){URL.revokeObjectURL(url);toast('This video is too short or could not be read.','error');return;}
      if(v.duration>14400){URL.revokeObjectURL(url);toast('This video is over 4 hours. Please cut it shorter first.','error');return;}
      setPlaying(false);if(B.url)URL.revokeObjectURL(B.url);if(B.el&&B.el!==v)unhold(B.el);
      B={zoom:1,px:0,py:0,file:file,url:url,el:v,w:v.videoWidth,h:v.videoHeight,dur:v.duration,start:0,end:v.duration};
      st.pps=v.duration>300?clamp(4000/v.duration,1,20):clamp(Math.round(Math.min(160,Math.max(20,260/v.duration*1.0))),20,160);if(v.duration<8)st.pps=90;
      MUS.forEach(function(m){m.base=B;m.t0=0;m.t1=Math.min(v.duration,m.dur-m.off);});MUB=B;T=0;$('vs-empty').style.display='none';v.currentTime=0.05;thumb=null;L=L.filter(function(x){return x.type!=='logo'||!x.auto;});renderTL();toolbar();updTime();buildThumbs();
      if(st.fmt==='banner'&&!L.some(function(x){return x.type==='logo';})){var lg=addLayer({type:'logo',auto:true,col:false,w:20,x:.14,y:.60,t0:0,t1:B.dur});sel=null;panel=false;renderTL();toolbar();sheet();draw();}
      if(v.videoWidth>v.videoHeight&&st.fmt==='9:16')toast('This video is wide. Try "Fit all" or the 16:9 size.','success');
    };
    v.onseeked=function(){draw();};v.onloadeddata=function(){draw();};
    v.onerror=function(){URL.revokeObjectURL(url);toast('This video could not be opened in the browser. Try an MP4.','error');};v.src=url;
  }

  /* ---------- export: every frame at its exact time ---------- */
  var CODECS=['avc1.640032','avc1.64002A','avc1.640029','avc1.4D0029','avc1.4D001F','avc1.42E01F'];
  async function pickConfig(fw,fh,FPS,vbps,skip){
    var sizes=[[fw,fh]],r16=function(n){return Math.round(n/16)*16;};
    [0.667,0.5].forEach(function(k){sizes.push([r16(fw*k),r16(fh*k)]);});
    for(var si=skip||0;si<sizes.length;si++){
      for(var ci=0;ci<CODECS.length;ci++){
        var hws=['no-preference','prefer-software'];
        for(var hi=0;hi<hws.length*2;hi++){
          var cfg={codec:CODECS[ci],width:sizes[si][0],height:sizes[si][1],bitrate:Math.round(vbps*(sizes[si][0]*sizes[si][1])/(fw*fh)),framerate:FPS,avc:{format:'avc'},latencyMode:(hi<hws.length&&!skip)?'quality':'realtime',hardwareAcceleration:hws[hi%hws.length]};
          try{var s=await VideoEncoder.isConfigSupported(cfg);if(s&&s.supported){return {cfg:cfg,scaled:si>0};}}catch(e){}
        }
      }
    }
    return null;
  }
  function showProg(on,pct,txt){if(ytPlain&&$('vs-ytp')){var yp=$('vs-ytp');if(yp&&on)yp.textContent=Math.round(pct||0)+'% · '+(txt||'');return;}var p=$('vs-prog');if(!p){if(!on)return;p=document.createElement('div');p.id='vs-prog';p.className='scr';
      p.innerHTML='<div class="card" style="padding-top:20vh;text-align:center"><div id="vs-ptitle" style="font-weight:800;font-size:1.1rem;margin-bottom:.8rem">Creating your video</div><div style="height:10px;border-radius:6px;background:#272b33;overflow:hidden"><div id="vs-bar" style="height:100%;width:0;background:#16d8e6"></div></div><div id="vs-ptxt" style="margin:.7rem 0;color:#9aa1ad"></div><button class="btn2" id="vs-stop">Stop</button></div>';
      ov.appendChild(p);$('vs-stop').onclick=function(){cancel=true;};}
    p.style.display=on?'':'none';if(on){$('vs-ptitle').textContent=batchMode?batchMode.title:'Creating your video';$('vs-bar').style.width=(pct||0)+'%';$('vs-ptxt').textContent=txt||'';}}
  var batchMode=null,plainSize=null,plainLogo=true;
  var stripOn=(function(){try{return localStorage.getItem('vs_strip')!=='0';}catch(e){return true;}})();
  // blue strip on the left edge with the media name moving upwards for ever (only when there is no banner)
  function drawStrip(c,W,H,t){
    var nm=(BR()||'BUZA MEDIA').toUpperCase(),sw=Math.round(W*0.075),fs=Math.round(sw*0.5);
    c.save();c.fillStyle='#1f65fb';c.fillRect(0,0,sw,H);
    c.fillStyle='rgba(255,255,255,.9)';c.fillRect(sw-Math.max(2,W*0.004),0,Math.max(2,W*0.004),H);
    c.beginPath();c.rect(0,0,sw,H);c.clip();
    c.translate(sw/2,H);c.rotate(-Math.PI/2);
    c.font='800 '+fs+'px '+HFONT;c.textAlign='left';c.textBaseline='middle';c.fillStyle='#ffffff';
    var unit=nm+'  •  POWERED BY DENIS JACKSON  •  ',pw=c.measureText(unit).width,off=((t||0)*H*0.16)%pw;
    for(var x=off-pw;x<H+pw;x+=pw)c.fillText(unit,x,0);
    c.restore();
  }
  function ytLogoStr(){try{var v=localStorage.getItem('vs_yt_logo');return v===null?12:Math.max(0,Math.min(100,+v||0));}catch(e){return 12;}}
  // YouTube copy: every time a video is saved, a plain landscape (16:9) copy of the WHOLE video is made too (no banner, headline or overlays)
  var ytAuto=(function(){try{return localStorage.getItem('vs_yt_auto')!=='0';}catch(e){return true;}})(),ytPlain=false,ytRes=null;
  async function makePic(){
    var d=fmtD(),k=Math.min(2,2400/Math.max(d[0],d[1])),W=Math.round(d[0]*k),H=Math.round(d[1]*k),c=document.createElement('canvas');c.width=W;c.height=H;var g=c.getContext('2d');
    setPlaying(false);var sv=sel;sel=null;try{drawScene(g,W,H,B.el,false,Math.min(T,B.dur-0.01));}finally{sel=sv;}
    var blob=await new Promise(function(r){c.toBlob(r,'image/jpeg',0.93);});
    if(!blob){toast('Could not create the picture.','error');return;}
    showPicResult(blob);
  }
  async function make(retry){
    if(B.img){if(!busy)await makePic();return;}
    if(busy)return;
    var light=!!retry||fastMode();try{localStorage.removeItem('vs_light');}catch(e){}
    if(!B.el){toast('Add your video first.','error');return;}
    if(!(window.VideoEncoder&&window.VideoFrame)){toast('This browser cannot create video. Please use Chrome, Edge or a recent Safari.','error');return;}
    setPlaying(false);
    var fast=fastMode()||ytPlain,d=fmtD(),FPS=fast?24:30,dur=keptDur(),n=Math.round(dur*FPS),i;
    var vbps=Math.max(250000,Math.min(fast?2800000:5500000,Math.floor((44*1024*1024*8)/dur-(dur>600?100000:160000))));
    var pc=await pickConfig(d[0],d[1],FPS,vbps,light?1:0);try{localStorage.setItem('vs_exporting','1');}catch(e){}
    if(!pc){toast('This device cannot create video here. Please try Chrome on another phone or a computer.','error');return;}
    var vcfg=pc.cfg,RW=vcfg.width,RH=vcfg.height;
    if(pc.scaled)toast('Making the video in a smaller size ('+RW+'×'+RH+') so this device can handle it.','success');
    if(!ytPlain)clearResult();busy=true;cancel=false;awakeOn();var rv=hold(document.createElement('video'));
    var pips=pipList();
    try{
      var vs=[],vdesc=null,aenc=null,asamples=[],adesc=null,acodec='',sr=48000,ch=2,pre=312;
      rv.src=B.url;rv.muted=true;rv.playsInline=true;rv.preload='auto';
      showProg(true,0,'Getting ready…');
      await new Promise(function(res,rej){var dn=false,ok=function(){if(!dn){dn=true;res();}};rv.onloadeddata=ok;rv.oncanplay=ok;rv.onerror=function(){rej(new Error('video'));};setTimeout(function(){if(!dn){if(rv.readyState>=1)ok();else rej(new Error('video-timeout'));}},12000);try{rv.load();}catch(e){}});
      var rc=document.createElement('canvas');rc.width=RW;rc.height=RH;var rctx=rc.getContext('2d');
      var encErr=null;var venc=new VideoEncoder({output:function(c,m){var dd=new Uint8Array(c.byteLength);c.copyTo(dd);
        if(m&&m.decoderConfig&&m.decoderConfig.description)vdesc=new Uint8Array(m.decoderConfig.description.buffer?m.decoderConfig.description:m.decoderConfig.description);
        vs.push({data:dd,d:1000,key:c.type==='key'});},error:function(e){encErr=e;}});
      venc.configure(vcfg);
      var hasSound=false;
      var capture=st.snd&&!retry&&!!window.AudioEncoder&&!!window.AudioData&&'requestVideoFrameCallback' in HTMLVideoElement.prototype&&(B.file.size>150*1048576||B.dur>900||(isPhone()&&(B.file.size>30*1048576||B.dur>120))),capOn=false,capCtx=null,capN=0,capWant=Math.round(dur*48000);
      var mts=MUS.filter(function(m){return m.base===B&&m.buf;}),muOn=mts.length>0;
      if(MUS.some(function(m){return m.base===B&&!m.buf;}))toast('The song is NOT in the saved video (its website blocks it). Download it and use “Add song from my phone”.','error');
      if(capture&&muOn){muOn=false;toast('Music is not added to very long videos on this phone.','error');}
      if((st.snd||muOn)&&window.AudioEncoder&&window.AudioData&&!capture){
        showProg(true,0,'Reading the sound…');
        try{
          var ac=new (window.AudioContext||window.webkitAudioContext)({sampleRate:48000});
          var buf=null;if(st.snd){try{buf=await ac.decodeAudioData(await B.file.arrayBuffer());}catch(e){if(!muOn)throw e;buf=null;}}if(ac.close)ac.close();
          if(!buf&&!muOn)throw new Error('nosound');
          ch=muOn?2:Math.min(2,buf.numberOfChannels);sr=48000;var acfg=null;
          var cfgs=[{codec:'mp4a.40.2',sampleRate:sr,numberOfChannels:ch,bitrate:dur>600?64000:128000},{codec:'opus',sampleRate:sr,numberOfChannels:ch,bitrate:dur>600?48000:96000}];
          for(i=0;i<cfgs.length&&!acfg;i++){try{if((await AudioEncoder.isConfigSupported(cfgs[i])).supported)acfg=cfgs[i];}catch(e){}}
          if(acfg){
            acodec=acfg.codec==='opus'?'opus':'aac';
            aenc=new AudioEncoder({output:function(c,m){var dd=new Uint8Array(c.byteLength);c.copyTo(dd);
              if(m&&m.decoderConfig&&m.decoderConfig.description){var ds=m.decoderConfig.description;adesc=new Uint8Array(ds.buffer?ds.buffer.slice(ds.byteOffset,ds.byteOffset+ds.byteLength):ds);}
              var dl=c.duration?Math.round(c.duration*sr/1e6):(acodec==='aac'?1024:960);asamples.push({data:dd,d:dl});},error:function(e){throw e;}});
            aenc.configure(acfg);
            var step=4800,chans=[],outS=0,segs=keptSegs();
            for(i=0;i<ch;i++)chans.push(buf?buf.getChannelData(Math.min(i,buf.numberOfChannels-1)):null);
            var mtr=mts.map(function(m){var cc=[],q;for(q=0;q<ch;q++)cc.push(m.buf.getChannelData(Math.min(q,m.buf.numberOfChannels-1)));return {m:m,c:cc,n:m.buf.length};});
            var totS=buf?buf.length:Math.floor(B.dur*sr);
            for(var sg=0;sg<segs.length;sg++){
              var s0=Math.floor(segs[sg].a*sr),s1=Math.min(totS,Math.floor(segs[sg].b*sr));
              for(var p=s0;p<s1;p+=step){
                var m=Math.min(step,s1-p),pl=new Float32Array(m*ch);
                for(i=0;i<ch;i++)if(chans[i])pl.set(chans[i].subarray(p,p+m),i*m);
                if(muOn)for(var mq=0;mq<mtr.length;mq++){var mm=mtr[mq].m,mc=mtr[mq].c,ts0=mm.t0*sr,ts1=mm.t1*sr;if(p+m>ts0&&p<ts1){for(var jj=0;jj<m;jj++){var ps=p+jj;if(ps<ts0||ps>=ts1)continue;var mi=Math.floor(ps-ts0+mm.off*sr);if(mi>=mtr[mq].n)break;var gn=mm.vol*Math.min(1,(ts1-ps)/(0.8*sr));for(i=0;i<ch;i++){var vv=pl[i*m+jj]+mc[i][mi]*gn;pl[i*m+jj]=vv>1?1:vv<-1?-1:vv;}}}}
                var ad=new AudioData({format:'f32-planar',sampleRate:sr,numberOfFrames:m,numberOfChannels:ch,timestamp:Math.round(outS*1e6/sr),data:pl});
                aenc.encode(ad);ad.close();outS+=m;
                while(aenc.encodeQueueSize>20)await new Promise(function(r){setTimeout(r,5);});
              }
            }
            await aenc.flush();hasSound=asamples.length>0&&!!adesc;
          }
        }catch(e){hasSound=false;}
        if(!hasSound)toast('No sound could be read from this video, so the new video will have no sound.','error');
      }
      function mkCapEnc(){return (async function(){var cf=[{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:96000},{codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:96000}],ac2=null,q;
        for(q=0;q<cf.length&&!ac2;q++){try{if((await AudioEncoder.isConfigSupported(cf[q])).supported)ac2=cf[q];}catch(e){}}
        if(!ac2)return false;acodec=ac2.codec==='opus'?'opus':'aac';sr=48000;ch=2;
        aenc=new AudioEncoder({output:function(c,m){var dd=new Uint8Array(c.byteLength);c.copyTo(dd);
          if(m&&m.decoderConfig&&m.decoderConfig.description){var ds=m.decoderConfig.description;adesc=new Uint8Array(ds.buffer?ds.buffer.slice(ds.byteOffset,ds.byteOffset+ds.byteLength):ds);}
          var dl=c.duration?Math.round(c.duration*sr/1e6):(acodec==='aac'?1024:960);asamples.push({data:dd,d:dl});},error:function(e){}});
        aenc.configure(ac2);return true;})();}
      if(capture){var okc=false;try{okc=await mkCapEnc();}catch(e){}if(!okc)capture=false;}
      var poster='',next=0;
      function encodeCanvas(k){
        if(k===0)poster=rc.toDataURL('image/jpeg',0.9);
        var fr=new VideoFrame(rc,{timestamp:Math.round(k*1e6/FPS),duration:Math.round(1e6/FPS)});
        venc.encode(fr,{keyFrame:k%60===0});fr.close();
      }
      var tStart=Date.now();function prog(){var left=next>8?Math.max(0,Math.round((Date.now()-tStart)/1000*(n-next)/next)):0;showProg(true,Math.min(100,next/n*100),(next/FPS).toFixed(1)+' / '+dur.toFixed(1)+' s'+(left?' · about '+(left>=60?Math.ceil(left/60)+' min':left+' s')+' left':'')+' · keep this screen open');}
      function scene(t){drawScene(rctx,RW,RH,rv,false,t);}
      function pipSync(t){pips.forEach(function(l){var v=l.el;if(!visible(l,t)){if(!v.paused)try{v.pause();}catch(e){}return;}
        var w=pipWant(l,t);if(v.paused)try{var p=v.play();if(p&&p.catch)p.catch(function(){});}catch(e){}if(Math.abs(v.currentTime-w)>0.3)try{v.currentTime=w;}catch(e){}});}
      function playPhase(){
        return new Promise(function(resolve){
          var last=Date.now(),fin=false;
          function finish(r){if(fin)return;fin=true;capOn=false;clearInterval(wd);try{rv.pause();}catch(e){}pausePips();resolve(r);}
          var wd=setInterval(function(){if(Date.now()-last>3000)finish(false);},500);
          function cb(now,meta){
            last=Date.now();var t=meta.mediaTime;
            var cutNow=cutAt(t);
            if(cutNow){ // inside a removed part: do not save this frame, jump to the end of the cut
              var scap=capOn;capOn=false;
              if(cutNow.b>=B.end-0.03){finish(true);return;}
              var onSeek=function(){rv.removeEventListener('seeked',onSeek);capOn=scap;};rv.addEventListener('seeked',onSeek);
              try{rv.currentTime=cutNow.b;}catch(e){capOn=scap;}
              rv.requestVideoFrameCallback(cb);return;}
            pipSync(t);scene(t);
            var idx=Math.min(n-1,Math.max(0,Math.round(outT(t)*FPS)));
            while(next<=idx){encodeCanvas(next);next++;}
            prog();
            if(cancel||next>=n||t>=B.end){finish(true);return;}
            if(venc.encodeQueueSize>5){
              // phone cannot keep up: pause the clip until the encoder catches up (prevents running out of memory)
              var sc=capOn;capOn=false;try{rv.pause();}catch(e){}pausePips();
              (function wait(){last=Date.now();if(fin||cancel){return;}if(venc.encodeQueueSize>1){setTimeout(wait,25);return;}
                last=Date.now();capOn=sc;var pp=rv.play();if(pp&&pp.catch)pp.catch(function(){});rv.requestVideoFrameCallback(cb);})();
              return;}
            rv.requestVideoFrameCallback(cb);
          }
          rv.onended=function(){while(next<n){encodeCanvas(next);next++;}finish(true);};
          pips.forEach(function(l){try{l.el.currentTime=0;}catch(e){}});
          if(capture){try{
            capCtx=new (window.AudioContext||window.webkitAudioContext)({sampleRate:48000});
            var csrc=capCtx.createMediaElementSource(rv),csp=capCtx.createScriptProcessor(4096,2,2),zg=capCtx.createGain();zg.gain.value=0;
            csp.onaudioprocess=function(e){if(!capOn||!aenc||capN>=capWant)return;var ib=e.inputBuffer,m=Math.min(ib.length,capWant-capN),pl=new Float32Array(m*2);
              pl.set(ib.getChannelData(0).subarray(0,m),0);pl.set(ib.getChannelData(ib.numberOfChannels>1?1:0).subarray(0,m),m);
              try{var ad=new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:m,numberOfChannels:2,timestamp:Math.round(capN*1e6/48000),data:pl});aenc.encode(ad);ad.close();capN+=m;}catch(er){}};
            csrc.connect(csp);csp.connect(zg);zg.connect(capCtx.destination);rv.muted=false;if(capCtx.resume)capCtx.resume();
          }catch(e){capture=false;}}
          seekTo(rv,B.start).then(function(){rv.playbackRate=1;capOn=!!capture;var p=rv.play();if(p&&p.catch)p.catch(function(){finish(false);});rv.requestVideoFrameCallback(cb);});
        });
      }
      if(!retry&&'requestVideoFrameCallback' in HTMLVideoElement.prototype&&document.visibilityState==='visible'){
        await playPhase();
        while(venc.encodeQueueSize>0)await new Promise(function(r){setTimeout(r,10);});
      }
      for(;next<n&&!cancel&&!encErr;){
        var t=srcT(next/FPS);
        await seekTo(rv,Math.min(t,Math.max(0,B.dur-0.001)));
        for(var q=0;q<pips.length;q++){var pv=pips[q].el;if(visible(pips[q],t))await seekTo(pv,Math.min(pipWant(pips[q],t),Math.max(0,(pv.duration||1)-0.001)));}
        scene(t);encodeCanvas(next);next++;
        while(venc.encodeQueueSize>6)await new Promise(function(r){setTimeout(r,4);});
        if(next%3===0)prog();
      }
      if(encErr)throw encErr;
      if(cancel){try{venc.close();}catch(e){}showProg(false);toast('Stopped.');return;}
      if(capture&&aenc){
        showProg(true,99,'Finishing the sound…');
        try{await aenc.flush();hasSound=asamples.length>0&&!!adesc;}catch(e){hasSound=false;}
        try{if(capCtx&&capCtx.state!=='closed'&&capCtx.close)capCtx.close().catch(function(){});}catch(e){}
        if(!hasSound)toast('No sound could be read from this video, so the new video will have no sound.','error');
      }else if(st.snd&&!retry&&!hasSound&&(B.file.size>150*1048576||B.dur>900)){toast('Sound for very long videos needs Chrome or Edge on a computer. This video will have no sound.','error');}
      await venc.flush();venc.close();
      if(!vdesc||!vs.length)throw new Error('encode');
      var vtrack={kind:'v',samples:vs,w:RW,h:RH,desc:vdesc,ts:FPS*1000,dur:vs.length/FPS};
      var atrack=hasSound?{kind:'a',samples:asamples,codec:acodec,desc:adesc,ch:ch,sr:sr,ts:sr,pre:pre,dur:0}:null;
      if(atrack){var tot=0;asamples.forEach(function(s){tot+=s.d;});atrack.dur=tot/sr;
        if(acodec==='opus'&&adesc&&adesc.length>=12&&adesc[0]===0x4F)atrack.pre=adesc[10]+adesc[11]*256;}
      if(batchMode&&batchMode.raw){showProg(false);batchMode.tracks={v:vtrack,a:atrack};batchMode.poster=poster;batchMode.acodec=acodec;return;}
      var blob=mux(vtrack,atrack);showProg(false);
      if(blob.size>100*1024*1024){toast('The video came out too big. Make it shorter and try again.','error');return;}
      if(batchMode){batchMode.blob=blob;return;}
      showResult(blob,poster,acodec);
      if(ytAuto&&!B.img&&!ytPlain)setTimeout(autoYT,800);
    }catch(err){
      showProg(false);try{rv.pause();}catch(e){}pausePips();
      if(batchMode){batchMode.err=true;}
      else if(!retry&&!cancel){toast('Trying again in a safer way…','success');setTimeout(function(){busy=false;make(1);},300);}
      else toast('Could not create the video on this device ('+String(err&&err.message||err).slice(0,60)+'). Try a shorter clip, another file, or Chrome.','error');
    }finally{busy=false;awakeOff();try{rv.pause();rv.removeAttribute('src');rv.load();}catch(e){}unhold(rv);try{if(capCtx&&capCtx.state!=='closed'&&capCtx.close)capCtx.close().catch(function(){});}catch(e){}try{localStorage.removeItem('vs_exporting');}catch(e){}draw();}
  }

  /* ---------- result: download + post to social media ---------- */
  function showSaveFallback(r){
    if(!r||r.querySelector('#vs-fb')||!result)return;var d=document.createElement('div');d.id='vs-fb';d.style.cssText='margin-top:.5rem;font-size:.82rem;color:#c5cad3;line-height:1.5';
    d.innerHTML='Saving started. Check your <b>Downloads</b> or <b>Gallery</b>. If it did not appear, <a href="'+result.url+'" target="_blank" rel="noopener" style="color:#16d8e6;font-weight:700">tap here to open it</a>, then press and hold the '+(result.pic?'picture':'video')+' (or use the ⋮ menu) and choose Save / Download.';
    var host=r.querySelector('.card');host.appendChild(d);
  }
  function showPicResult(blob){
    clearResult();
    var name=(BR()?BR().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'picture':'buza-media')+'-'+new Date().toISOString().slice(0,10)+'.jpg';
    result={blob:blob,url:URL.createObjectURL(blob),name:name,poster:null,pic:true};
    var r=document.createElement('div');r.id='vs-res';r.className='scr';
    r.innerHTML='<div class="card"><div style="display:flex;align-items:center;justify-content:space-between"><b style="font-size:1.1rem">Your picture is ready</b><button class="ib" id="vs-rb" aria-label="Back to editing">✕</button></div>'+
      '<img alt="Your picture" src="'+result.url+'" style="width:100%;max-height:60vh;object-fit:contain;border-radius:12px;background:#000"><div style="color:#9aa1ad;font-size:.8rem;margin-top:.3rem">'+(blob.size/1048576).toFixed(1)+' MB · JPG</div>'+
      '<div style="margin-top:.6rem"><button class="btn2 p" id="vs-dl">⬇ Save picture</button>'+(window.BUZA_CAL_ADD?'<button class="btn2" id="vs-cal">📅 Add to calendar</button>':'')+'</div></div>';
    ov.appendChild(r);
    $('vs-rb').onclick=function(){r.remove();};
    $('vs-dl').onclick=function(){anchorDl();toast('Saving… find it in Downloads / Gallery.','success');showSaveFallback(r);};
    if($('vs-cal'))$('vs-cal').onclick=function(){window.BUZA_CAL_ADD(result.blob,'image',result.name);};
  }
  function clearResult(){if(result&&result.url)URL.revokeObjectURL(result.url);if(ytRes&&ytRes.url)URL.revokeObjectURL(ytRes.url);ytRes=null;result=null;var r=$('vs-res');if(r)r.remove();}
  async function autoYT(){
    var box=$('vs-ytbox');if(!box||!result||busy||!B.el||B.img)return;
    var head='<b>▶ YouTube version (landscape)</b>',blob=null,tries=0,dead=false;
    // stop the video on the result screen so the phone only does one job at a time
    try{var rvv=document.querySelector('#vs-res video');if(rvv)rvv.pause();}catch(e){}
    for(tries=0;tries<2&&!blob&&!dead;tries++){
      box=$('vs-ytbox');if(!box||!result)return;
      box.innerHTML=head+'<div style="margin-top:.3rem">'+(tries?'Trying again in a slower, safer way…':'Making the whole video in 16:9 for YouTube (no banner or edits). Please wait…')+'<br><span id="vs-ytp">0%</span></div><button class="btn2" id="vs-ytskip" style="margin-top:.4rem">Skip</button>';
      var skipped=false,timedOut=false;
      $('vs-ytskip').onclick=function(){skipped=true;cancel=true;};
      await new Promise(function(r){setTimeout(r,tries?1500:900);});   // let the screen settle first
      var wd=setTimeout(function(){timedOut=true;cancel=true;},Math.max(60000,keptDur()*3500+40000));
      try{ytPlain=true;batchMode={title:'YouTube version',blob:null,err:false};await make(tries);blob=batchMode&&batchMode.blob;}
      catch(e){blob=null;}
      finally{clearTimeout(wd);batchMode=null;ytPlain=false;cancel=false;try{draw();}catch(e){}}
      if(skipped){dead=true;break;}
      await new Promise(function(r){setTimeout(r,300);});
    }
    box=$('vs-ytbox');if(!box||!result)return;
    if(!blob){box.innerHTML=head+'<div style="margin-top:.3rem">'+(dead?'Skipped.':'Could not make it this time.')+'</div><button class="btn2" id="vs-ytre" style="margin-top:.4rem">Try again</button>';
      $('vs-ytre').onclick=function(){autoYT();};return;}
    if(ytRes&&ytRes.url)URL.revokeObjectURL(ytRes.url);
    ytRes={blob:blob,url:URL.createObjectURL(blob),name:(result.name||'video.mp4').replace(/\.mp4$/,'')+'-youtube.mp4'};
    var cur=ytLogoStr();
    box.innerHTML='<b>▶ YouTube version (landscape 16:9) is ready</b><video controls playsinline src="'+ytRes.url+'" style="width:100%;margin-top:.4rem;border-radius:10px;background:#000"></video><div style="color:#9aa1ad;font-size:.8rem;margin:.3rem 0">'+(blob.size/1048576).toFixed(1)+' MB · whole video, no banner or edits. "Schedule for YouTube" below uses this one.</div>'
      +'<div style="margin:.4rem 0;font-size:.82rem">Buza Media logo in the centre: <b id="vs-ytlv">'+(cur?cur+'%':'Off')+'</b><input type="range" id="vs-ytl" min="0" max="60" step="2" value="'+cur+'" style="width:100%"><button class="btn2" id="vs-ytrm" style="margin-top:.2rem">Remake with this strength</button></div>'
      +'<button class="btn2 p" id="vs-ytdl">⬇ Save YouTube video</button>';
    $('vs-ytl').oninput=function(){$('vs-ytlv').textContent=this.value>0?this.value+'%':'Off';try{localStorage.setItem('vs_yt_logo',this.value);}catch(e){}};
    $('vs-ytrm').onclick=function(){autoYT();};
    $('vs-ytdl').onclick=function(){var a=document.createElement('a');a.href=ytRes.url;a.download=ytRes.name;document.body.appendChild(a);a.click();setTimeout(function(){a.remove();},500);};
  }
  function showResult(blob,poster,acodec){
    var name=(BR()?BR().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'video':'buza-media')+'-'+new Date().toISOString().slice(0,10)+'.mp4';
    result={blob:blob,url:URL.createObjectURL(blob),name:name,poster:poster};
    var r=document.createElement('div');r.id='vs-res';r.className='scr';
    r.innerHTML='<div class="card"><div style="display:flex;align-items:center;justify-content:space-between"><b style="font-size:1.1rem">Your video is ready</b><button class="ib" id="vs-rb" aria-label="Back to editing">✕</button></div>'+
      '<video controls playsinline src="'+result.url+'"></video><div style="color:#9aa1ad;font-size:.8rem">'+(blob.size/1048576).toFixed(1)+' MB · MP4'+(acodec==='opus'?' · sound in Opus format (Instagram may not play it; use Chrome on a phone for AAC)':'')+'</div>'+
      '<label style="display:block;margin-top:.7rem;color:#9aa1ad;font-size:.8rem">Video from (optional, e.g. Wasafi Media)</label><input type="text" id="vs-credit" maxlength="80" placeholder="Wasafi Media">'+
      '<label style="display:block;color:#9aa1ad;font-size:.8rem">YouTube title (optional)</label><input type="text" id="vs-ytt" maxlength="90" placeholder="Uses the first line of the caption if empty">'+
      '<label style="display:block;color:#9aa1ad;font-size:.8rem">Time between scheduled videos</label><select id="vs-gap" style="width:100%;padding:.55rem;border-radius:10px;background:#0b0d11;color:#eceff4;border:1px solid #303642;margin-bottom:.4rem"><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option></select>'+
      '<label style="display:block;color:#9aa1ad;font-size:.8rem">Caption</label><textarea id="vs-cap" rows="3" maxlength="1800" placeholder="Write the caption here"></textarea>'+
      '<div><button class="btn2" id="vs-dl">⬇ Save video</button><button class="btn2 p" id="vs-post"><i class="ti ti-send"></i> <span>Post now</span></button><button class="btn2" id="vs-yt">▶ Post to YouTube</button><button class="btn2" id="vs-sch">🕒 Schedule (1 per hour)</button>'+(window.BUZA_CAL_ADD?'<button class="btn2" id="vs-cal">📅 Add to calendar</button>':'')+'</div><div id="vs-st" style="color:#c5cad3;font-size:.85rem;margin-top:.4rem"></div></div>';
    ov.appendChild(r);
    if(ytAuto&&!B.img){var yb=document.createElement('div');yb.id='vs-ytbox';yb.style.cssText='margin:.7rem 0;padding:.7rem;border:1px solid #303642;border-radius:12px;color:#c5cad3;font-size:.85rem';yb.innerHTML='<b>▶ YouTube version (landscape)</b><div style="margin-top:.3rem">Getting ready…</div>';var cv=r.querySelector('.card video');cv.parentNode.insertBefore(yb,cv.nextSibling);}
    $('vs-rb').onclick=function(){r.remove();};
    $('vs-dl').onclick=function(){saveToPhone(this);showSaveFallback(r);};
    $('vs-post').onclick=function(){post(this);};
    $('vs-sch').onclick=function(){schedule(this);};
    if($('vs-cal'))$('vs-cal').onclick=function(){window.BUZA_CAL_ADD(result.blob,'video',result.name);};
    $('vs-yt').onclick=function(){scheduleYT(this,ytRes&&ytRes.blob);};
  }
  function fmtT(iso){return new Date(iso).toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});}
  async function schedule(btn){
    if(BR()){toast('Posting is for the site owner. Press Save video instead.','error');return;}
    var stt=$('vs-st'),say=function(t){stt.textContent=t;};
    if(btn.dataset.busy||!result)return;
    if(typeof isLoggedIn!=='undefined'&&!isLoggedIn){toast('Log in as admin first.','error');return;}
    btn.dataset.busy='1';btn.disabled=true;var old=btn.textContent;btn.textContent='Uploading…';
    var credit=$('vs-credit').value.replace(/\s+/g,' ').trim(),cap=$('vs-cap').value.trim();
    if(credit)cap=(cap?cap+'\n\n':'')+'Video kutoka '+credit;
    try{
      try{dlNow();}catch(e){}
      var vb=blobOv||result.blob;
      var id=await ytUpload(vb,title,desc,function(p){say('Uploading to YouTube… '+p+'% · keep this tab open');btn.textContent='Uploading '+p+'%';});
      say('✅ Posted on YouTube: https://youtu.be/'+id+(isPhone()?' · Tap “Save to phone” to keep a copy.':''));
      btn.textContent='Posted ✓';
    }catch(e){say('Could not post to YouTube: '+String((e&&e.message)||e).slice(0,160));btn.disabled=false;btn.textContent=old;delete btn.dataset.busy;}
  }
  function gapMin(){var g=$('vs-gap');return Math.round((g?+g.value:1)*60)||60;}
  function fmtDur(x){x=Math.round(x);return Math.floor(x/60)+':'+('0'+(x%60)).slice(-2);}
  var spHeads=[],spPlayEnd=0;
  // removed middle parts (source seconds), shown red on the timeline and skipped in preview and in the saved video
  var CUTS=[],cutMark=null;
  function cutsIn(){var a=CUTS.map(function(c){return {a:Math.max(B.start,Math.min(c.a,c.b)),b:Math.min(B.end,Math.max(c.a,c.b))};}).filter(function(c){return c.b-c.a>0.05;}).sort(function(x,y){return x.a-y.a;}),o=[];
    a.forEach(function(c){var l=o[o.length-1];if(l&&c.a<=l.b+0.01){l.b=Math.max(l.b,c.b);}else o.push({a:c.a,b:c.b});});return o;}
  function cutAt(t){var cs=cutsIn();for(var i=0;i<cs.length;i++){if(t>=cs[i].a-0.001&&t<cs[i].b-0.001)return cs[i];}return null;}
  function keptDur(){var d=B.end-B.start;cutsIn().forEach(function(c){d-=c.b-c.a;});return Math.max(0.1,d);}
  function outT(t){var o=t-B.start;cutsIn().forEach(function(c){if(t>=c.b)o-=c.b-c.a;else if(t>c.a)o-=t-c.a;});return Math.max(0,o);}
  function srcT(o){var t=B.start+o;cutsIn().forEach(function(c){if(t>=c.a-0.0001)t+=c.b-c.a;});return t;}
  function keptSegs(){var cs=cutsIn(),segs=[],p=B.start;cs.forEach(function(c){if(c.a>p)segs.push({a:p,b:c.a});p=c.b;});if(B.end>p)segs.push({a:p,b:B.end});return segs;}
  // keep the screen on while making/uploading videos (re-asked whenever the app comes back to the front)
  var awake={n:0,lock:null,on:false};
  async function awakeAsk(){try{if(awake.on&&navigator.wakeLock&&(!awake.lock||awake.lock.released)&&document.visibilityState==='visible'){awake.lock=await navigator.wakeLock.request('screen');}}catch(e){}}
  function awakeOn(){awake.n++;awake.on=true;awakeAsk();}
  function awakeOff(){awake.n=Math.max(0,awake.n-1);if(!awake.n){awake.on=false;try{if(awake.lock)awake.lock.release();}catch(e){}awake.lock=null;}}
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')awakeAsk();});
  window.addEventListener('beforeunload',function(e){if(awake.on){e.preventDefault();e.returnValue='';}});
  function splitPlan(len){var span=Math.max(0.1,B.end-B.start),n=Math.max(1,Math.ceil(span/len-0.001));return {n:n,per:span/n,span:span};}
  function splitSheet(sh){
    var len=+(sh.getAttribute('data-len')||180);
    sh.innerHTML='<div style="color:#c5cad3;font-size:.8rem;margin-bottom:.3rem">Cut this video into equal parts. Get every part in a list to save, or schedule them.</div>'+
      '<div class="sl" style="display:flex;gap:.6rem"><label style="flex:1">Part length<select id="sp-len" style="width:100%;padding:.5rem;border-radius:10px;background:#0b0d11;color:#eceff4;border:1px solid #303642"><option value="30">30 seconds</option><option value="60">1 minute</option><option value="120">2 minutes</option><option value="180">3 minutes</option></select></label>'+
      '<label style="flex:1">Time between posts<select id="sp-gap" style="width:100%;padding:.5rem;border-radius:10px;background:#0b0d11;color:#eceff4;border:1px solid #303642"><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option></select></label></div>'+
      '<div id="sp-info" style="color:#16d8e6;font-size:.82rem;margin:.2rem 0"></div>'+
      '<label style="display:flex;gap:.5rem;align-items:center;margin:.4rem 0;font-size:.82rem;color:#c5cad3"><input type="checkbox" id="sp-lab" '+(spLab?'checked':'')+'> Write “PART 1/4, PART 2/4…” under the headline</label>'+
      '<button class="btn2 p" id="sp-mk" style="width:100%">✂ Make the parts · show a list to save</button>'+
      '<button class="btn2" id="sp-go" style="width:100%;margin-top:.35rem">Make parts &amp; schedule them instead</button><div id="sp-st" style="color:#c5cad3;font-size:.8rem;margin-top:.35rem"></div><div id="sp-list"></div>'+
      '<textarea id="sp-head" rows="2" maxlength="120" placeholder="Headline for every part"></textarea>'+
      '<div style="margin:.35rem 0 .1rem;font-size:.8rem;color:#c5cad3">Tap ▶ to listen to a part, then write its headline. Empty = the headline above.</div><div id="sp-parts" style="max-height:30vh;overflow:auto;border:1px solid #303642;border-radius:12px;padding:.4rem"></div>'+
      '<textarea id="sp-cap" rows="2" maxlength="900" placeholder="Caption (optional)" style="margin-top:.35rem"></textarea>'+
      '<label style="display:flex;gap:.5rem;align-items:center;margin:.4rem 0;font-size:.82rem;color:#c5cad3"><input type="checkbox" id="sp-yt"> Also schedule every part on YouTube (max 5 a day)</label>';
    sh.style.display='';sh.style.maxHeight='46vh';sizeCv();
    $('sp-len').value=String(len);$('sp-head').value=st.head;
    var info=function(){var pl=splitPlan(+$('sp-len').value);$('sp-info').textContent=fmtDur(pl.span)+' → '+pl.n+(pl.n===1?' part':' parts')+' of about '+fmtDur(pl.per)+' · about '+Math.ceil(pl.span/60)+' min to make, keep the screen on';sh.setAttribute('data-len',$('sp-len').value);};
    var parts=function(){
      var pl=splitPlan(+$('sp-len').value),box=$('sp-parts');if(!box)return;box.innerHTML='';
      for(var i=0;i<pl.n&&i<40;i++){(function(i){
        var row=document.createElement('div');row.style.cssText='display:flex;gap:.4rem;align-items:center;margin:.25rem 0';
        var lb=document.createElement('span');lb.innerHTML='PART '+(i+1)+'/'+pl.n+'<br><span style="font-weight:500;color:#8b93a1">'+fmtDur(B.start+i*pl.per)+'</span>';lb.style.cssText='font-size:.7rem;font-weight:700;color:#16d8e6;min-width:4rem;line-height:1.2';
        var pb=document.createElement('button');pb.className='ib';pb.type='button';pb.setAttribute('aria-label','Listen to part '+(i+1));pb.innerHTML=sym('play',20);pb.style.cssText='flex:none;width:2.2rem;height:2.2rem';
        var inp=document.createElement('input');inp.type='text';inp.maxLength=120;inp.placeholder='Same as above';inp.value=spHeads[i]||'';inp.style.cssText='flex:1;min-width:0;padding:.45rem .6rem;border-radius:10px;background:#0b0d11;color:#eceff4;border:1px solid #303642;font-size:.9rem';
        var show=function(){var p2=splitPlan(+$('sp-len').value);T=clamp(B.start+i*p2.per+0.05,0,B.dur);seek(T);st.head=(inp.value.trim()||$('sp-head').value.trim());draw();};
        inp.addEventListener('focus',show);inp.addEventListener('input',function(){spHeads[i]=inp.value;st.head=inp.value.trim()||$('sp-head').value.trim();draw();});
        pb.onclick=function(){var p2=splitPlan(+$('sp-len').value),a=B.start+i*p2.per;if(playing&&spPlayEnd){setPlaying(false);return;}T=clamp(a+0.02,0,B.dur);seek(T);st.head=(inp.value.trim()||$('sp-head').value.trim());draw();spPlayEnd=Math.min(B.end,a+p2.per);setPlaying(true);};
        row.appendChild(lb);row.appendChild(pb);row.appendChild(inp);box.appendChild(row);})(i);}
    };
    spShowList();$('sp-lab').onchange=function(){spLab=this.checked;};
    info();parts();$('sp-len').onchange=function(){info();parts();};$('sp-head').oninput=function(e){st.head=e.target.value;draw();};
    $('sp-mk').onclick=function(){splitMake(this,{len:+$('sp-len').value,head:$('sp-head').value.trim(),heads:spHeads.map(function(x){return String(x||'').trim();}),lab:$('sp-lab').checked});};
    $('sp-go').onclick=function(){splitRun(this,{lab:$('sp-lab').checked,len:+$('sp-len').value,gap:(+$('sp-gap').value)*60,head:$('sp-head').value.trim(),heads:spHeads.map(function(x){return String(x||'').trim();}),cap:$('sp-cap').value.trim(),yt:$('sp-yt').checked});};
  }
  var spOut=[],spLab=true;
  function spShowList(){
    var box=$('sp-list');if(!box)return;box.innerHTML='';if(!spOut.length)return;
    var h=document.createElement('div');h.style.cssText='margin:.6rem 0 .3rem;font-weight:700;font-size:.85rem;color:#16d8e6';h.textContent='Your '+spOut.length+' video'+(spOut.length===1?'':'s')+' — save each one';box.appendChild(h);
    var dl=function(o){var a=document.createElement('a');a.href=o.url;a.download=o.name;document.body.appendChild(a);a.click();setTimeout(function(){a.remove();},500);};
    spOut.forEach(function(o){
      var row=document.createElement('div');row.style.cssText='display:flex;gap:.5rem;align-items:center;margin:.35rem 0;padding:.4rem;border:1px solid #303642;border-radius:12px';
      var v=document.createElement('video');v.src=o.url;v.controls=true;v.playsInline=true;v.preload='metadata';v.style.cssText='width:38%;max-height:9rem;border-radius:8px;background:#000;flex:none';
      var t=document.createElement('div');t.style.cssText='flex:1;min-width:0;font-size:.78rem;color:#c5cad3';t.innerHTML='<b style="color:#eceff4">'+o.label+'</b><br>'+fmtDur(o.dur)+' · '+(o.blob.size/1048576).toFixed(1)+' MB';
      var b=document.createElement('button');b.className='btn2 p';b.type='button';b.textContent='⬇ Save';b.style.cssText='flex:none';b.onclick=function(){dl(o);};
      row.appendChild(v);row.appendChild(t);row.appendChild(b);box.appendChild(row);});
    var all=document.createElement('button');all.className='btn2';all.type='button';all.style.cssText='width:100%;margin-top:.3rem';all.textContent='⬇ Save all '+spOut.length+' videos';
    all.onclick=function(){spOut.forEach(function(o,i){setTimeout(function(){dl(o);},i*900);});toast('Saving all videos… if your phone asks, allow multiple downloads.','success');};
    box.appendChild(all);
  }
  async function splitMake(btn,o){
    var say=function(t){if($('sp-st'))$('sp-st').textContent=t;};
    if(busy||btn.dataset.busy)return;
    var pl=splitPlan(o.len);
    if(pl.n>40){toast('That makes too many parts. Choose longer parts.','error');return;}
    var hOf=function(i){return (o.heads&&o.heads[i])||o.head||'';};
    if(st.fmt==='banner'){for(var hi=0;hi<pl.n;hi++)if(!hOf(hi)){say('Part '+(hi+1)+' has no headline. Write the main headline in the box below, then press again.');toast('Write the headline first.','error');return;}}
    spOut.forEach(function(x){try{URL.revokeObjectURL(x.url);}catch(e){}});spOut=[];spShowList();
    btn.dataset.busy='1';btn.disabled=true;
    var s0=B.start,e0=B.end,h0=st.head,failed=false;
    awakeOn();
    try{
      for(var i=0;i<pl.n&&!failed;i++){
        B.start=s0+i*pl.per;B.end=(i===pl.n-1)?e0:s0+(i+1)*pl.per;T=B.start;
        var tag='PART '+(i+1)+'/'+pl.n,hh=hOf(i);
        st.head=o.lab?(hh?hh+'\n'+tag:tag):hh;
        var blob=null;
        for(var tr=0;tr<2&&!blob;tr++){
          batchMode={title:'Part '+(i+1)+' of '+pl.n,blob:null,err:false};cancel=false;
          say((tr?'Trying part ':'Making part ')+(i+1)+' of '+pl.n+(tr?' again, slower…':'…'));
          try{await make(tr);}catch(e){}
          blob=batchMode&&batchMode.blob;
          if(cancel)break;
        }
        if(!blob){failed=true;break;}
        var base='buza-part-'+(i+1)+'-of-'+pl.n;
        spOut.push({blob:blob,url:URL.createObjectURL(blob),name:base+'.mp4',label:'Part '+(i+1)+' of '+pl.n,dur:B.end-B.start});
        batchMode=null;spShowList();
      }
      say(failed?(spOut.length+' of '+pl.n+' made. '+(cancel?'Stopped.':'A part could not be made on this device.')+' You can save the ones that are ready.'):'✅ All '+pl.n+' parts are ready. Save them below.');
      if(!failed)toast('All parts are ready.','success');
    }catch(e){say('Something failed. '+spOut.length+' of '+pl.n+' are ready.');}
    finally{batchMode=null;B.start=s0;B.end=e0;st.head=h0;awakeOff();btn.disabled=false;delete btn.dataset.busy;renderTL();draw();spShowList();}
  }
  async function splitRun(btn,o){
    if(BR()){toast('Posting is for the site owner. Press Save video instead.','error');return;}
    var stt=$('sp-st'),say=function(t){if($('sp-st'))$('sp-st').textContent=t;};
    if(busy||btn.dataset.busy)return;
    if(typeof isLoggedIn!=='undefined'&&!isLoggedIn){toast('Log in as admin first.','error');return;}
    var pl=splitPlan(o.len);
    if(pl.n>40){toast('That makes too many parts. Choose longer parts.','error');return;}
    var hOf=function(i){return (o.heads&&o.heads[i])||o.head||'';};
    if(st.fmt==='banner'){for(var hi=0;hi<pl.n;hi++)if(!hOf(hi)){toast('Part '+(hi+1)+' has no headline. Write the main headline, or one for that part.','error');return;}}
    if(!confirm(pl.n+' video'+(pl.n===1?'':'s')+' will be made and scheduled. Keep this screen on until it finishes. Start?'))return;
    btn.dataset.busy='1';btn.disabled=true;
    var s0=B.start,e0=B.end,h0=st.head,wl=null,done=0,failed=false,chain=Promise.resolve(),lastAt=null,makeFail=false;
    awakeOn();
    try{
      for(var i=0;i<pl.n&&!failed;i++){
        B.start=s0+i*pl.per;B.end=(i===pl.n-1)?e0:s0+(i+1)*pl.per;T=B.start;
        var tag='PART '+(i+1)+'/'+pl.n;
        var hh=hOf(i);st.head=o.lab===false?hh:(hh?hh+'\n'+tag:tag);
        batchMode={title:'Part '+(i+1)+' of '+pl.n,blob:null,err:false};cancel=false;
        say('Making part '+(i+1)+' of '+pl.n+'…');
        await make(0);
        var blob=batchMode.blob;
        if(!blob){failed=true;makeFail=true;break;}
        // upload + schedule this part in the background while the next part is being made (keeps the order of the slots)
        (function(idx,bl,tg,hd){
          var prev=chain;
          chain=prev.then(async function(){
            if(failed)return;
            var pr=await sb.functions.invoke('social-post-video',{body:{action:'prepare'}});
            if(pr.error||!pr.data||pr.data.error)throw new Error('prepare');
            var up=await sb.storage.from('social-videos').uploadToSignedUrl(pr.data.path,pr.data.token,bl,{contentType:'video/mp4'});
            if(up.error)throw new Error('upload');
            var cap=(o.cap?o.cap+'\n\n':'')+(hd?hd:'')+(o.lab===false?'':(hd?' · ':'')+tg.charAt(0)+tg.slice(1).toLowerCase());
            var rs=await sb.rpc('schedule_video',{p_path:pr.data.path,p_caption:cap,p_gap:o.gap});
            if(rs.error)throw new Error('schedule');
            if(o.yt){var ys=await sb.rpc('schedule_youtube',{p_path:pr.data.path,p_title:(hd?hd+' ':'')+tg,p_desc:cap+(B.h>=B.w?'\n\n#Shorts':'')});void ys;}
            done++;lastAt=rs.data;say('Made '+(idx+1)+' of '+pl.n+' · scheduled '+done+'. Last one: '+fmtT(rs.data));
          }).catch(function(){failed=true;});
        })(i,blob,tag,hOf(i));
        batchMode.blob=null;blob=null;
      }
      say('Finishing the uploads… keep this screen on');await chain;
      if(!failed&&done===pl.n){say('✅ All '+pl.n+' parts are scheduled. The last one posts at '+fmtT(lastAt)+'. You can close this now.');toast('All parts scheduled.','success');}
      else if(makeFail){say(done+' of '+pl.n+' scheduled. '+(cancel?'Stopped.':'A part could not be made on this device.'));}
      else if(failed&&done<pl.n){say(done+' of '+pl.n+' scheduled. Something failed (internet?). Try again for the rest.');}
    }catch(e){say(done+' of '+pl.n+' scheduled. Something failed. Check your internet and try again.');}
    finally{batchMode=null;B.start=s0;B.end=e0;st.head=h0;awakeOff();btn.disabled=false;delete btn.dataset.busy;renderTL();draw();}
  }
  // Post a video to the connected YouTube channel straight from this browser (Neon hands out a short-lived Google key; the video never goes through a server)
  async function ytUpload(blob,title,desc,prog){
    if(typeof NEON_API==='undefined'||typeof neonToken!=='function'||!neonToken())throw new Error('Log in as admin first.');
    var r=await fetch(NEON_API+'/youtube',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+neonToken().token},body:JSON.stringify({action:'token'})});
    var j=await r.json().catch(function(){return {};});
    if(!r.ok||!j.access_token)throw new Error(j.error||'YouTube is not connected. Open the YouTube page and connect first.');
    var meta={snippet:{title:String(title||'Buza Media').slice(0,100),description:String(desc||'').slice(0,4900),categoryId:'25'},status:{privacyStatus:'public',selfDeclaredMadeForKids:false}};
    var init=await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{method:'POST',headers:{Authorization:'Bearer '+j.access_token,'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':'video/mp4','X-Upload-Content-Length':String(blob.size)},body:JSON.stringify(meta)});
    if(!init.ok){var t=await init.text();throw new Error('YouTube refused the upload ('+init.status+') '+t.slice(0,120));}
    var loc=init.headers.get('Location');if(!loc)throw new Error('YouTube gave no upload address.');
    return await new Promise(function(res,rej){
      var x=new XMLHttpRequest();x.open('PUT',loc);x.setRequestHeader('Content-Type','video/mp4');
      x.upload.onprogress=function(e){if(e.lengthComputable&&prog)prog(Math.min(99,Math.round(e.loaded*100/e.total)));};
      x.onload=function(){try{var o=JSON.parse(x.responseText);if(x.status<300&&o.id)res(o.id);else rej(new Error((o.error&&o.error.message)||('YouTube error '+x.status)));}catch(e){rej(new Error('YouTube error '+x.status));}};
      x.onerror=function(){rej(new Error('Network error during the upload.'));};x.send(blob);
    });
  }
  async function scheduleYT(btn,blobOv){
    if(BR()){toast('Posting is for the site owner. Press Save video instead.','error');return;}
    var stt=$('vs-st'),say=function(t){stt.textContent=t;};
    if(btn.dataset.busy||!result)return;
    if(typeof isLoggedIn!=='undefined'&&!isLoggedIn){toast('Log in as admin first.','error');return;}
    btn.dataset.busy='1';btn.disabled=true;var old=btn.textContent;btn.textContent='Scheduling…';
    var credit=$('vs-credit').value.replace(/\s+/g,' ').trim(),cap=$('vs-cap').value.trim();
    var title=$('vs-ytt').value.trim()||cap.split('\n')[0].trim()||'Buza Media';
    var desc=cap+(credit?'\n\nVideo kutoka '+credit:'');
    if(!blobOv&&B.el&&B.h>=B.w&&B.dur<=180)desc+=(desc?'\n\n':'')+'#Shorts';
    try{
      try{dlNow();}catch(e){}
      say('Uploading the video… keep this tab open');
      var pr=await sb.functions.invoke('social-post-video',{body:{action:'prepare'}});
      if(pr.error||!pr.data||pr.data.error)throw new Error('prepare');
      var up=await sb.storage.from('social-videos').uploadToSignedUrl(pr.data.path,pr.data.token,blobOv||result.blob,{contentType:'video/mp4'});
      if(up.error)throw new Error('upload');
      var rs=await sb.rpc('schedule_youtube',{p_path:pr.data.path,p_title:title,p_desc:desc});
      if(rs.error)throw new Error('schedule');
      say('✅ YouTube: scheduled for '+fmtT(rs.data)+' (Tanzania time). Max 5 a day; a full day moves to the next.'+(isPhone()?' Tap “Save to phone” to keep a copy.':''));
      btn.textContent='Scheduled ✓';
    }catch(e){say('Could not schedule for YouTube. Check your internet and try again.');btn.disabled=false;btn.textContent=old;delete btn.dataset.busy;}
  }
  async function showQueue(){
    var q=$('vs-qp');if(q)q.remove();q=document.createElement('div');q.id='vs-qp';q.className='scr';
    q.innerHTML='<div class="card"><div style="display:flex;align-items:center;justify-content:space-between"><b style="font-size:1.1rem">Scheduled videos</b><button class="ib" id="vs-qx" aria-label="Close">✕</button></div><div id="vs-ql" style="margin-top:.6rem;color:#9aa1ad">Loading…</div></div>';
    ov.appendChild(q);$('vs-qx').onclick=function(){q.remove();};
    var r=await sb.from('video_queue').select('id,path,caption,scheduled_at,status,results,platform').order('scheduled_at',{ascending:false}).limit(30);
    var el=$('vs-ql');if(!el)return;
    if(r.error){el.textContent='Log in as admin to see the queue.';return;}
    if(!r.data.length){el.textContent='Nothing scheduled yet.';return;}
    var lab={queued:'Waiting',posting:'Posting…',processing:'Instagram processing',done:'Posted ✓',failed:'Failed'};
    el.innerHTML=r.data.map(function(it){var cap=String(it.caption||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').slice(0,60);
      var err=(it.status==='failed'?(it.results||[]).filter(function(x){return x.status==='failed';}).map(function(x){return x.platform+': '+String(x.error||'').slice(0,80);}).join(' · '):'');
      return '<div style="padding:.5rem 0;border-top:1px solid #272b33"><div style="color:#fff">'+(it.platform==='youtube'?'▶ YouTube · ':'FB + IG · ')+fmtT(it.scheduled_at)+' · <b>'+lab[it.status]+'</b></div><div style="font-size:.8rem">'+(cap||'(no caption)')+'</div>'+(err?'<div style="font-size:.75rem;color:#ff8a8a">'+err.replace(/</g,'&lt;')+'</div>':'')+'<button class="btn2" data-pv="'+String(it.path||'').replace(/"/g,'')+'">▶ Preview</button>'+(it.status==='queued'&&window.IGSched?'<button class="btn2 p" data-pn="'+it.id+'">🚀 Post now</button>':'')+(it.status==='queued'?'<button class="btn2" data-del="'+it.id+'">Cancel</button>':'')+'</div>';}).join('');
    el.onclick=async function(e){var pn=e.target.closest('button[data-pn]');
      if(pn){var row=r.data.filter(function(x){return String(x.id)===pn.getAttribute('data-pn');})[0];pn.disabled=true;pn.textContent='Posting…';var rr=await window.IGSched.postNow(row);toast(rr.msg,rr.ok?'success':'error');showQueue();return;}
      var pv=e.target.closest('button[data-pv]');
      if(pv){var holder=pv.parentNode.querySelector('video');if(holder){holder.pause();holder.remove();pv.textContent='▶ Preview';return;}
        var u=sb.storage.from('social-videos').getPublicUrl(pv.getAttribute('data-pv')).data.publicUrl;
        var vv=document.createElement('video');vv.src=u;vv.controls=true;vv.playsInline=true;vv.setAttribute('playsinline','');vv.preload='metadata';vv.style.cssText='width:100%;max-height:60vh;border-radius:12px;margin-top:.4rem;background:#000';
        pv.parentNode.insertBefore(vv,pv.nextSibling);pv.textContent='✕ Close preview';vv.play().catch(function(){});return;}
      var b=e.target.closest('button[data-del]');if(!b)return;b.disabled=true;await sb.from('video_queue').delete().eq('id',b.getAttribute('data-del')).eq('status','queued');showQueue();};
  }
  function isWeak(){try{return (navigator.deviceMemory&&navigator.deviceMemory<=4)||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4);}catch(e){return false;}}
  function fastMode(){try{var q=localStorage.getItem('vs_q');if(q==='fast')return true;if(q==='best')return false;}catch(e){}return false;}
  function isStandalone(){try{return (window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true;}catch(e){return false;}}
  function isPhone(){try{return matchMedia('(pointer:coarse)').matches||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);}catch(e){return false;}}
  // Desktop: normal download. Phone / installed app: never navigate away (that closes the app), use the share sheet instead.
  function anchorDl(){var a=document.createElement('a');a.href=result.url;a.download=result.name;a.rel='noopener';a.style.display='none';document.body.appendChild(a);a.click();setTimeout(function(){a.remove();},500);}
  function dlNow(){if(!result||isPhone()||isStandalone())return;anchorDl();}
  function isIOS(){try{return /iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);}catch(e){return false;}}
  // One tap = the video saves. Computer and Android: normal download. iPhone: the system "Save Video" sheet (a download would close the app there).
  async function saveToPhone(btn){
    if(!result)return;
    if(isIOS()){
      var file=null;try{file=new File([result.blob],result.name,{type:'video/mp4'});}catch(e){}
      if(file&&navigator.canShare&&navigator.share){
        try{if(navigator.canShare({files:[file]})){await navigator.share({files:[file],title:'Buza Media video'});toast('Tap “Save Video” in the list.','success');return;}}
        catch(e){if(e&&e.name==='AbortError')return;}
      }
    }
    anchorDl();toast('Saving… find it in Downloads / Gallery.','success');
  }
  async function post(btn){
    if(BR()){toast('Posting is for the site owner. Press Save video instead.','error');return;}
    var lab=btn.querySelector('span'),stt=$('vs-st'),say=function(t){stt.textContent=t;};
    if(btn.dataset.busy||!result)return;
    if(typeof isLoggedIn!=='undefined'&&!isLoggedIn){toast('Log in as admin first.','error');return;}
    btn.dataset.busy='1';btn.disabled=true;if(lab)lab.textContent='Posting…';
    try{dlNow();}catch(e){}
    var credit=$('vs-credit').value.replace(/\s+/g,' ').trim(),cap=$('vs-cap').value.trim();
    if(credit)cap=(cap?cap+'\n\n':'')+'Video kutoka '+credit;
    var done=[],failed=[],name=function(p){return p.charAt(0).toUpperCase()+p.slice(1);};
    try{
      say('Uploading the video… keep this tab open');
      var pr=await sb.functions.invoke('social-post-video',{body:{action:'prepare'}});
      if(pr.error||!pr.data||pr.data.error)throw new Error('prepare');
      var up=await sb.storage.from('social-videos').uploadToSignedUrl(pr.data.path,pr.data.token,result.blob,{contentType:'video/mp4'});
      if(up.error)throw new Error('upload');
      say('Sending to social media…');
      var sr=await sb.functions.invoke('social-post-video',{body:{action:'start',path:pr.data.path,caption:cap}});
      if(sr.error||!sr.data||sr.data.error)throw new Error('start');
      var wait=[];
      (sr.data.results||[]).forEach(function(r){
        if(r.status==='published')done.push(name(r.platform));else if(r.status==='processing')wait.push(r);
        else failed.push(name(r.platform)+': '+String(r.error||'failed').slice(0,110));
      });
      for(var w=0;w<wait.length;w++){
        var r=wait[w],ok=false;
        for(var k=0;k<200&&!ok;k++){
          say('Instagram is processing the video… '+Math.round((k*6)/60*10)/10+' min'+(done.length?' (posted to '+done.join(' & ')+' already)':''));
          await new Promise(function(res){setTimeout(res,6000);});
          var f=await sb.functions.invoke('social-post-video',{body:{action:'finish',container:r.container,account:r.account}});
          var dd=f.data||{};
          if(dd.status==='published'){done.push(name(r.platform));ok=true;}
          else if(dd.status==='failed'){failed.push(name(r.platform)+': '+String(dd.error||'failed').slice(0,110));ok=true;}
        }
        if(!ok)failed.push(name(r.platform)+': still processing after 20 minutes. Check Instagram later.');
      }
      var msg=(done.length?'Posted to '+done.join(' & ')+'.':'')+(failed.length?(done.length?' ':'')+'Not posted: '+failed.join(' | '):'');
      say(msg||'Nothing to post: no social account is switched on.');
      toast(done.length?('Posted to '+done.join(' & ')+(failed.length?' (some failed)':'')+'.'):'Could not post the video.',done.length&&!failed.length?'success':'error');
    }catch(e){say('Could not post the video right now. Please try again.');toast('Could not post the video right now.','error');}
    delete btn.dataset.busy;btn.disabled=false;if(lab)lab.textContent='Post to social media';
  }
  /* a still picture + music -> short MP4 (used for the live goal posts). Returns a Blob or null. */
  async function stillVideo(src,secs,audioUrl){
    if(!(window.VideoEncoder&&window.VideoFrame))return null;
    var FPS=10,k=Math.min(1,1080/src.width),RW=Math.round(src.width*k/16)*16,RH=Math.round(src.height*k/2)*2,n=Math.round(secs*FPS),i;
    var pc=await pickConfig(RW,RH,FPS,1800000,0);if(!pc)return null;
    var rc=document.createElement('canvas');rc.width=pc.cfg.width;rc.height=pc.cfg.height;var x=rc.getContext('2d');x.drawImage(src,0,0,rc.width,rc.height);
    var vs=[],vdesc=null,err=null;
    var venc=new VideoEncoder({output:function(c,m){var dd=new Uint8Array(c.byteLength);c.copyTo(dd);if(m&&m.decoderConfig&&m.decoderConfig.description)vdesc=new Uint8Array(m.decoderConfig.description.buffer?m.decoderConfig.description:m.decoderConfig.description);vs.push({data:dd,d:1000,key:c.type==='key'});},error:function(e){err=e;}});
    venc.configure(pc.cfg);
    for(i=0;i<n;i++){var f=new VideoFrame(rc,{timestamp:Math.round(i*1e6/FPS)});venc.encode(f,{keyFrame:i%10===0});f.close();while(venc.encodeQueueSize>8)await new Promise(function(r){setTimeout(r,5);});}
    await venc.flush();venc.close();if(err||!vdesc||!vs.length)return null;
    var asamples=[],adesc=null,hasSound=false,sr=48000,ch=2,acodec='aac';
    try{
      if(audioUrl&&window.AudioEncoder&&window.AudioData){
        var raw=await (await fetch(audioUrl)).arrayBuffer(),oc=new (window.OfflineAudioContext||window.webkitOfflineAudioContext)(2,sr,sr);
        var buf=await oc.decodeAudioData(raw);ch=Math.min(2,buf.numberOfChannels);
        var acfg=null,cfs=[{codec:'mp4a.40.2',sampleRate:sr,numberOfChannels:ch,bitrate:128000},{codec:'opus',sampleRate:sr,numberOfChannels:ch,bitrate:96000}];
        for(i=0;i<cfs.length&&!acfg;i++){try{if((await AudioEncoder.isConfigSupported(cfs[i])).supported)acfg=cfs[i];}catch(e){}}
        acodec=acfg&&acfg.codec==='opus'?'opus':'aac';
        if(acfg){
          var aenc=new AudioEncoder({output:function(c,m){var dd=new Uint8Array(c.byteLength);c.copyTo(dd);if(m&&m.decoderConfig&&m.decoderConfig.description){var ds=m.decoderConfig.description;adesc=new Uint8Array(ds.buffer?ds.buffer.slice(ds.byteOffset,ds.byteOffset+ds.byteLength):ds);}asamples.push({data:dd,d:c.duration?Math.round(c.duration*sr/1e6):(acodec==='aac'?1024:960)});},error:function(){}});
          aenc.configure(acfg);
          var total=Math.min(buf.length,Math.round(secs*sr)),fade=Math.round(sr*0.6),step=4800,chans=[];
          for(i=0;i<ch;i++)chans.push(buf.getChannelData(i));
          for(var p=0;p<total;p+=step){
            var m2=Math.min(step,total-p),pl=new Float32Array(m2*ch);
            for(i=0;i<ch;i++){var seg=chans[i].subarray(p,p+m2),o=pl.subarray(i*m2,(i+1)*m2);for(var j=0;j<m2;j++){var g=(total-(p+j))<fade?(total-(p+j))/fade:1;o[j]=seg[j]*g;}}
            var ad=new AudioData({format:'f32-planar',sampleRate:sr,numberOfFrames:m2,numberOfChannels:ch,timestamp:Math.round(p*1e6/sr),data:pl});
            aenc.encode(ad);ad.close();
            while(aenc.encodeQueueSize>20)await new Promise(function(r){setTimeout(r,5);});
          }
          await aenc.flush();hasSound=asamples.length>0&&!!adesc;
        }
      }
    }catch(e){hasSound=false;}
    var vtrack={kind:'v',samples:vs,w:pc.cfg.width,h:pc.cfg.height,desc:vdesc,ts:FPS*1000,dur:vs.length/FPS};
    var atrack=null;if(hasSound){var tot=0;asamples.forEach(function(q){tot+=q.d;});atrack={kind:'a',samples:asamples,codec:acodec,desc:adesc,ch:ch,sr:sr,ts:sr,pre:312,dur:tot/sr};if(acodec==='opus'&&adesc&&adesc.length>=12&&adesc[0]===0x4F)atrack.pre=adesc[10]+adesc[11]*256;}
    var blob=mux(vtrack,atrack);blob.hasSound=hasSound;return blob;
  }
  window.VSStillVideo=stillVideo;
  /* ---------- Music track (like Instagram): a song on its own timeline row ---------- */
  var MUS=[],MU=null,MUB=null,muSel=false,MUMAX=3;
  function muEsc(x){return String(x==null?'':x).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function muDrop(){if(!MU)return;try{MU.aud.pause();}catch(e){}try{if(/^blob:/.test(MU.url))URL.revokeObjectURL(MU.url);}catch(e){}var ix=MUS.indexOf(MU);if(ix>=0)MUS.splice(ix,1);MU=MUS.length?MUS[MUS.length-1]:null;if(!MU)muSel=false;}
  function muPlay(){
    MUS.forEach(function(m){if(!m.aud)return;var a=m.aud;a.volume=m.vol;
      if(playing&&!PH&&m.base===B&&T>=m.t0&&T<m.t1){var w=m.off+(T-m.t0);
        if(a.paused||Math.abs(a.currentTime-w)>0.35){try{a.currentTime=w;}catch(e){}}
        if(a.paused){var pr=a.play();if(pr&&pr.catch)pr.catch(function(){});}
      }else if(!a.paused)a.pause();});}
  function muUnlock(){MUS.forEach(function(m){var a=m.aud;if(!a||(playing&&T>=m.t0&&T<m.t1))return;try{a.muted=true;var pr=a.play();if(pr&&pr.then)pr.then(function(){a.pause();a.muted=false;}).catch(function(){a.muted=false;});else{a.pause();a.muted=false;}}catch(e){a.muted=false;}});}
  function muDecode(ab){return new Promise(function(res,rej){var oc=new (window.OfflineAudioContext||window.webkitOfflineAudioContext)(2,1,48000);var pr=oc.decodeAudioData(ab,res,rej);if(pr&&pr.catch)pr.catch(rej);});}
  async function addSong(src,title,artist,kdur){
    if(!B.el){toast('Add your video first, then add a song.','error');return false;}
    if(MUS.length>=MUMAX){toast('You can add up to '+MUMAX+' songs. Tap a pink bar and choose “Remove song” first.','error');return false;}
    toast('Adding song…','success');
    var blob;
    try{if(src&&src.size!==undefined)blob=src;else{var rs=await fetch(src);if(!rs.ok)throw new Error('http');blob=await rs.blob();}}
    catch(e){blob=null;}
    var buf=null,url,a=new Audio(),warn='';
    if(blob){try{buf=await muDecode(await blob.arrayBuffer());}catch(e){buf=null;}}
    if(!blob||!buf){
      if(typeof src==='string'&&kdur){url=src;warn='Added to the timeline for preview, but this song\'s website blocks saving it into the video. To save it in the video: download the song, then tap “Add song from my phone”.';}
      else{toast('This song could not be read. Try an MP3 or M4A file.','error');return false;}
    }else{
      if(buf.duration>3600){toast('That sound is too long (over 1 hour).','error');return false;}
      url=URL.createObjectURL(blob);}
    a.preload='auto';a.src=url;
    var sdur=buf?buf.duration:kdur;
    var t0=clamp(T,0,B.dur);if(B.dur-t0<1)t0=0;
    MU={title:title||'Song',artist:artist||'',url:url,buf:buf,dur:sdur,off:0,t0:t0,t1:Math.min(B.dur,t0+sdur),vol:1,aud:a,base:B};MUS.push(MU);MUB=B;
    muSel=true;sel=null;clipSel=false;panel=false;renderTL();toolbar();sheet();draw();
    toast(warn||'Song added. Drag the pink bar to move it, drag its ends to trim.',warn?'error':'success');return true;}
  function muFit(m){m.t0=0;m.off=Math.min(m.off,Math.max(0,m.dur-0.5));m.t1=Math.min(B.dur,m.t0+(m.dur-m.off));}
  function muSheet(sh){
    sh.innerHTML='<div style="color:#c5cad3;font-size:.8rem;margin-bottom:.3rem">🎵 '+muEsc(MU.title)+(MU.artist?' · '+muEsc(MU.artist):'')+'<br>Drag the bar to move it, drag its ends to trim. You can add up to '+MUMAX+' songs.</div><div class="sl"><span>Volume</span><input type="range" id="sh-mv" min="0" max="100" value="'+Math.round(MU.vol*100)+'"></div>';
    sh.style.display='';$('sh-mv').addEventListener('input',function(e){if(MU){MU.vol=+e.target.value/100;MU.aud.volume=MU.vol;}});sizeCv();}
  /* ---------- Songs finder: widely distributed songs (incl. Tanzania) + free-to-use music ---------- */
  ICO['ti-music']='<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>';
  var SG={el:null,tab:'pop',q:'',aud:null,playing:''};
  var SG_CHIPS=['Bongo Flava','Singeli','Diamond Platnumz','Harmonize','Zuchu','Alikiba','Rayvanny','Marioo','Nandy','Mbosso','Jux','Billnass','Taarab','Injili Tanzania'];
  var SG_SITES=[['YouTube','https://www.youtube.com/results?search_query='],['Spotify','https://open.spotify.com/search/'],['Audiomack','https://audiomack.com/search?q='],['Boomplay','https://www.boomplay.com/search/default/'],['Mdundo','https://mdundo.com/search?q='],['Apple Music','https://music.apple.com/tz/search?term=']];
  function sgEsc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function sgStop(){if(SG.aud){try{SG.aud.pause();}catch(e){}SG.aud=null;}SG.playing='';}
  function sgPlay(url,btn){
    if(SG.playing===url){sgStop();document.querySelectorAll('#vs-sg .pl').forEach(function(b){b.textContent='▶';});return;}
    sgStop();document.querySelectorAll('#vs-sg .pl').forEach(function(b){b.textContent='▶';});
    var a=new Audio(url);SG.aud=a;SG.playing=url;btn.textContent='⏸';
    a.onended=function(){sgStop();btn.textContent='▶';};a.onerror=function(){sgStop();btn.textContent='▶';toast('This preview cannot be played.','error');};
    a.play().catch(function(){sgStop();btn.textContent='▶';});}
  function sgLinks(q){return '<div class="lk">'+SG_SITES.map(function(s){return '<a target="_blank" rel="noopener" href="'+s[1]+encodeURIComponent(q)+'">'+s[0]+'</a>';}).join('')+'</div>';}
  async function sgSearch(){
    var q=(SG.q||'').trim(),box=document.getElementById('sg-res');if(!box)return;
    if(!q){box.innerHTML='<div class="sgm">Type a song or artist, or tap a name above.</div>';return;}
    box.innerHTML='<div class="sgm">Searching…</div>';sgStop();
    var html='';
    try{
      if(SG.tab==='pop'){
        var r=await fetch('https://itunes.apple.com/search?media=music&entity=song&limit=25&country=TZ&term='+encodeURIComponent(q));
        var j=await r.json(),rs=j.results||[];
        if(!rs.length){r=await fetch('https://itunes.apple.com/search?media=music&entity=song&limit=25&term='+encodeURIComponent(q));j=await r.json();rs=j.results||[];}
        html=rs.map(function(s){return '<div class="sr"><img src="'+sgEsc((s.artworkUrl60||'').replace('http:','https:'))+'" alt=""><div class="mt" data-add="'+sgEsc(s.previewUrl||'')+'" data-d="30" data-n="'+sgEsc(s.trackName)+'" data-a="'+sgEsc(s.artistName)+'"><b>'+sgEsc(s.trackName)+'</b><span>'+sgEsc(s.artistName)+' · tap to add (30 s clip)</span></div>'+(s.previewUrl?'<button class="pl" data-u="'+sgEsc(s.previewUrl)+'">▶</button>':'')+'<a target="_blank" rel="noopener" href="'+sgEsc(s.trackViewUrl||'#')+'">Info ↗</a></div>';}).join('');
        if(!html)html='<div class="sgm">Nothing found here. Use the buttons below to search on Tanzanian and world music sites.</div>';
        html+='<div class="sgm">Previews are 30 seconds. Find the full song on:</div>'+sgLinks(q);
      }else{
        var r2=await fetch('https://api.openverse.org/v1/audio/?page_size=25&q='+encodeURIComponent(q));
        var j2=await r2.json(),rs2=j2.results||[];
        html=rs2.map(function(s){var u=s.url||'';var m=Math.round((s.duration||0)/1000);return '<div class="sr"><div class="mt" data-add="'+sgEsc(u)+'" data-d="'+Math.round((s.duration||0)/1000)+'" data-n="'+sgEsc(s.title||'Song')+'" data-a="'+sgEsc(s.creator||'')+'"><b>'+sgEsc(s.title||'Untitled')+'</b><span>'+sgEsc(s.creator||'')+' · '+sgEsc((s.license||'').toUpperCase())+(m?' · '+Math.floor(m/60)+':'+('0'+m%60).slice(-2):'')+'</span></div>'+(u?'<button class="pl" data-u="'+sgEsc(u)+'">▶</button>':'')+'<a target="_blank" rel="noopener" href="'+sgEsc(s.foreign_landing_url||u)+'">Info ↗</a></div>';}).join('');
        if(!html)html='<div class="sgm">No free music found for that. Try a mood like “upbeat”, “afro”, “drums”.</div>';
        else html+='<div class="sgm">Free to use. Check the licence shown (CC BY = give the artist credit).</div>';
      }
    }catch(e){html='<div class="sgm">Could not load songs. Check your internet, or use the buttons below.</div>'+sgLinks(q);}
    box.innerHTML=html;
    box.querySelectorAll('.pl').forEach(function(b){b.onclick=function(){sgPlay(b.getAttribute('data-u'),b);};});
    box.querySelectorAll('.sr').forEach(function(row){var m=row.querySelector('.mt[data-add]');if(!m)return;row.style.cursor='pointer';row.onclick=async function(ev){if(ev.target.closest('a,.pl'))return;var u=m.getAttribute('data-add');if(!u){toast('No clip for this one. Use the buttons below.','error');return;}sgStop();
      var ok=await addSong(u,m.getAttribute('data-n'),m.getAttribute('data-a'),+m.getAttribute('data-d')||30);if(ok&&SG.el)SG.el.style.display='none';};});}
  function sgRender(){
    var el=SG.el;if(!el)return;
    el.innerHTML='<div class="sgh"><b>🎵 Find songs</b><button id="sg-x">✕</button></div>'+
      '<div class="sgt"><button data-t="pop" class="'+(SG.tab==='pop'?'on':'')+'">Popular songs</button><button data-t="free" class="'+(SG.tab==='free'?'on':'')+'">Free to use</button></div>'+
      '<form id="sg-f"><input id="sg-q" type="search" placeholder="Song or artist, e.g. Diamond Platnumz" value="'+sgEsc(SG.q)+'" autocomplete="off"><button>Search</button></form>'+
      '<div class="ch">'+SG_CHIPS.map(function(c){return '<button type="button" data-c="'+sgEsc(c)+'">'+sgEsc(c)+'</button>';}).join('')+'</div>'+
      '<button id="sg-ph" class="ph">📁 Add song from my phone</button><input type="file" id="sg-file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg" style="display:none">'+
      '<div id="sg-res" class="res"></div>'+
      '<div class="sgn">Tap a song to add it to your video. Full Tanzanian songs: download one from Mdundo, Boomplay or Audiomack, then tap “Add song from my phone”. Popular songs belong to their artists and labels. Use them only with permission or a licence, or your post can be muted or removed. “Free to use” tracks are safe when you follow their licence.</div>'+
      '<div class="sgm">Search the full catalogue on:</div><div id="sg-lk"></div>'+
      '<div class="sgm">Free music with no copyright claims: <a target="_blank" rel="noopener" href="https://www.youtube.com/audiolibrary">YouTube Audio Library</a> · <a target="_blank" rel="noopener" href="https://pixabay.com/music/">Pixabay Music</a> · <a target="_blank" rel="noopener" href="https://freemusicarchive.org/">Free Music Archive</a></div>';
    document.getElementById('sg-lk').innerHTML=sgLinks(SG.q||'Bongo Flava');
    document.getElementById('sg-ph').onclick=function(){document.getElementById('sg-file').click();};
    document.getElementById('sg-file').onchange=async function(e){var f=e.target.files[0];e.target.value='';if(!f)return;sgStop();var ok=await addSong(f,f.name.replace(/\.[^.]+$/,''),'');if(ok&&SG.el)SG.el.style.display='none';};
    document.getElementById('sg-x').onclick=function(){sgStop();el.style.display='none';};
    el.querySelectorAll('.sgt button').forEach(function(b){b.onclick=function(){SG.tab=b.getAttribute('data-t');sgRender();sgSearch();};});
    el.querySelectorAll('.ch button').forEach(function(b){b.onclick=function(){SG.q=b.getAttribute('data-c');document.getElementById('sg-q').value=SG.q;document.getElementById('sg-lk').innerHTML=sgLinks(SG.q);sgSearch();};});
    document.getElementById('sg-f').onsubmit=function(e){e.preventDefault();SG.q=document.getElementById('sg-q').value;document.getElementById('sg-lk').innerHTML=sgLinks(SG.q||'Bongo Flava');sgSearch();};
    sgSearch();}
  function openSongs(){
    if(!SG.el){
      var st2=document.createElement('style');
      st2.textContent='#vs-sg{position:fixed;inset:0;z-index:100010;background:#0e1014;color:#e8eaee;overflow:auto;padding:max(.8rem,env(safe-area-inset-top)) .9rem 1.5rem;font:14px/1.35 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;-webkit-user-select:text;user-select:text}'+
      '#vs-sg .sgh{display:flex;justify-content:space-between;align-items:center;font-size:1.1rem;margin-bottom:.6rem}#vs-sg .sgh button{background:#232733;color:#fff;border:0;border-radius:50%;width:38px;height:38px;font-size:1rem}'+
      '#vs-sg .sgt{display:flex;gap:.4rem;margin-bottom:.6rem}#vs-sg .sgt button{flex:1;padding:.55rem;border:0;border-radius:10px;background:#1b1f2a;color:#cfd3dc;font-weight:600}#vs-sg .sgt button.on{background:#2065fe;color:#fff}'+
      '#vs-sg form{display:flex;gap:.4rem}#vs-sg input{flex:1;min-width:0;padding:.65rem .8rem;border-radius:10px;border:1px solid #333a4a;background:#151822;color:#fff;font-size:16px}#vs-sg form button{padding:.65rem .9rem;border:0;border-radius:10px;background:#16d8e6;color:#06222a;font-weight:700}'+
      '#vs-sg .ch{display:flex;gap:.35rem;overflow-x:auto;padding:.6rem 0;-webkit-overflow-scrolling:touch}#vs-sg .ch button{flex:0 0 auto;padding:.4rem .75rem;border:1px solid #333a4a;border-radius:999px;background:#151822;color:#e8eaee;font-size:.8rem}'+
      '#vs-sg .sr{display:flex;align-items:center;gap:.6rem;padding:.5rem 0;border-bottom:1px solid #20242f}#vs-sg .sr img{width:44px;height:44px;border-radius:8px;object-fit:cover;background:#232733}#vs-sg .mt{flex:1;min-width:0;display:flex;flex-direction:column}#vs-sg .mt b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#vs-sg .mt span{font-size:.75rem;color:#9aa1b2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
      '#vs-sg .pl{width:38px;height:38px;border-radius:50%;border:0;background:#2065fe;color:#fff;font-size:.9rem;flex:0 0 auto}#vs-sg .sr a{color:#16d8e6;font-size:.8rem;text-decoration:none;flex:0 0 auto;padding:.4rem .5rem}'+
      '#vs-sg .sgm{color:#9aa1b2;font-size:.8rem;margin:.7rem 0 .4rem}#vs-sg .sgm a{color:#16d8e6}#vs-sg .sgn{background:#2a2110;color:#f5d77a;border-radius:10px;padding:.6rem .7rem;font-size:.78rem;margin-top:.8rem}'+
      '#vs-sg .ph{width:100%;padding:.75rem;margin:.2rem 0 .4rem;border:0;border-radius:12px;background:#e1306c;color:#fff;font-weight:700;font-size:.95rem}#vs-sg .mt{cursor:pointer}#vs-sg .lk{display:flex;flex-wrap:wrap;gap:.4rem}#vs-sg .lk a{padding:.5rem .8rem;border-radius:10px;background:#1b1f2a;color:#fff;text-decoration:none;font-size:.85rem;border:1px solid #333a4a}';
      document.head.appendChild(st2);
      SG.el=document.createElement('div');SG.el.id='vs-sg';document.body.appendChild(SG.el);}
    SG.el.style.display='block';sgRender();}
  window.__vsOpen=open;window.__vsSongs=openSongs;window.__ytUpload=ytUpload;window.__vsStill=stillVideo;
  window.__vs={st:st,B:function(){return B;},L:function(){return L;},make:make,addLayer:addLayer,result:function(){return result;},seek:seek,toggleKf:toggleKf,sel:function(i){sel=i;},setProp:setProp,T:function(){return T;},evalL:evalL};
  var ob=document.getElementById('vs-open');if(ob)ob.addEventListener('click',open);
  /* direct link without login: index.html#studio opens the editor straight away (editing works without the database) */
  try{if(/(^|[#&?])studio/.test(location.hash||'')||/[?&]studio/.test(location.search||''))setTimeout(open,200);}catch(e){}
})();
