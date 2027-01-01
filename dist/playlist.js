/* Soundtrack window and collapsible tab share one mounted player. */
(()=>{
 const el=id=>document.getElementById(id),tracks=window.EXO_TRACKS;
 let phase='idle',index=0,player=null,ready=false,wantsPlay=false,loading=false,playing=false,expanded=false,stopped=false,resumeOnReturn=false,loadTimer=null;
 const panel=el('soundtrack-panel'),list=el('playlist-tracks'),play=el('soundtrack-play'),miniTab=el('soundtrack-tab');
 const time=ms=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;
 const buttons=tracks.map((track,i)=>{const b=document.createElement('button');b.type='button';b.className='playlist-song';const n=document.createElement('span');n.className='song-number';n.textContent=String(i+1).padStart(2,'0');const title=document.createElement('span');title.className='song-title';title.textContent=track.title;const duration=document.createElement('span');duration.className='song-duration';duration.textContent=time(track.duration);b.append(n,title,duration);b.onclick=()=>select(i,true);list.append(b);return b});
 function clearLoad(){clearTimeout(loadTimer);loadTimer=null}
 function watchLoad(){if(loadTimer)return;loadTimer=setTimeout(()=>{loadTimer=null;if(playing)return;show('error');status('YouTube has not started. Press Play in the video below, Retry, or open this song on YouTube. Your browser or network may be blocking playback.');el('playlist-retry').hidden=false},15000)}
 function status(text){el('playlist-status').textContent=text}
 function retry(){clearLoad();phase='idle';wantsPlay=false;playing=false;ready=false;loading=false;resumeOnReturn=false;if(player){player.destroy();player=null}const host=document.createElement('div');host.id='soundtrack-video';el('playlist-video').replaceChildren(host);el('playlist-retry').hidden=true;render();open();status('Reconnecting to YouTube. Press Play when ready.');watchLoad()}
 // What the collapsed tab says. It describes the player and never controls it.
 const PHASES={idle:'Open player',loading:'Loading',playing:'Playing',paused:'Paused',stopped:'Stopped',error:'Not playing'};
 function show(next){phase=next;miniTab.dataset.phase=phase;el('tab-state').textContent=PHASES[phase];el('tab-title').textContent=phase==='idle'?'':tracks[index].title}
 function render(){el('playlist-title').textContent=tracks[index].title;el('playlist-counter').textContent=`${index+1} / ${tracks.length} · ${tracks[index].artist}`;el('soundtrack-source').href='https://www.youtube.com/watch?v='+tracks[index].id;panel.classList.toggle('is-playing',playing);play.title=playing?'Pause':'Play';show(phase);play.setAttribute('aria-label',playing?'Pause playlist':'Play playlist');buttons.forEach((b,i)=>b.setAttribute('aria-current',String(i===index)))}
 function open(){expanded=true;panel.hidden=false;miniTab.hidden=true;miniTab.setAttribute('aria-expanded','true');ensurePlayer()}
 function stop(){clearLoad();phase='stopped';wantsPlay=false;resumeOnReturn=false;stopped=true;if(ready)player.stopVideo();playing=false;close();render();status('Stopped. Press Play to start again.')}
 function close(){expanded=false;panel.hidden=true;miniTab.hidden=false;miniTab.setAttribute('aria-expanded','false');}
 // Hide the window only. Focus moves to the tab, so keyboard users keep their place.
 function dismiss(){close();miniTab.focus({preventScroll:true})}
 function ensurePlayer(){
  if(player||loading)return;loading=true;watchLoad();
  if(window.YT&&window.YT.Player){createPlayer();return}
  const prior=window.onYouTubeIframeAPIReady;window.onYouTubeIframeAPIReady=()=>{if(prior)prior();createPlayer()};
  const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.onerror=()=>{clearLoad();loading=false;show('error');el('playlist-retry').hidden=false;status('YouTube could not load. Use the YouTube link below or try Play again.')};document.head.append(script);
 }
 function createPlayer(){
  if(player)return;
  player=new YT.Player('soundtrack-video',{width:'298',height:'200',videoId:tracks[index].id,playerVars:{playsinline:1,rel:0,autoplay:wantsPlay&&(!panel.hidden||!miniTab.hidden)?1:0,origin:location.origin},events:{
   onReady:()=>{clearLoad();ready=true;loading=false;if(wantsPlay&&(!panel.hidden||!miniTab.hidden)){player.loadVideoById(tracks[index].id);status('Starting playback…');watchLoad()}else{player.cueVideoById(tracks[index].id);status('Ready. Choose a song or press Play.')}},
   onStateChange:e=>{
    if(e.data===YT.PlayerState.PLAYING){if((panel.hidden&&miniTab.hidden)||document.hidden){resumeOnReturn=true;player.pauseVideo();return}clearLoad();el('playlist-retry').hidden=true;phase='playing';playing=true;wantsPlay=true;status('Playing · next song starts automatically.')}
    else if(e.data===YT.PlayerState.ENDED){playing=false;if(wantsPlay&&(!panel.hidden||!miniTab.hidden)){if(index<tracks.length-1)select(index+1,true,false);else{phase='stopped';wantsPlay=false;status('Playlist finished. Choose a song to play again.')}}}
    else if(e.data===YT.PlayerState.PAUSED){clearLoad();phase='paused';playing=false;wantsPlay=false;status('Paused.')}
    else if(e.data===YT.PlayerState.BUFFERING){status('Loading song…');watchLoad()}
    render();
   },
   onAutoplayBlocked:()=>{clearLoad();phase='error';open();playing=false;wantsPlay=false;render();status('Press Play in the YouTube player to start the music.')},
   onError:e=>{clearLoad();phase='error';playing=false;wantsPlay=false;el('playlist-retry').hidden=false;if([100,101,150].includes(e.data))buttons[index].classList.add('unavailable');render();status(e.data===153?'YouTube could not verify this embed (153). Try Retry or open the song on YouTube.':'YouTube could not play this song (error '+e.data+'). Try Retry, Next, or open it on YouTube.')}
  }});
 }
 function select(next,autoplay,reveal=true){clearLoad();if(autoplay)watchLoad();index=(next+tracks.length)%tracks.length;wantsPlay=autoplay;stopped=false;playing=false;if(autoplay)phase='loading';render();if(reveal)open();else ensurePlayer();status(autoplay?'Starting '+tracks[index].title+'…':'Ready.');if(ready){if(autoplay)player.loadVideoById(tracks[index].id);else player.cueVideoById(tracks[index].id)}}
 function start(){clearLoad();watchLoad();wantsPlay=true;if(!playing)show('loading');open();status('Starting '+tracks[index].title+'…');if(ready){if(stopped)player.loadVideoById(tracks[index].id);else player.playVideo()}stopped=false}
 function startConcert(){clearLoad();watchLoad();wantsPlay=true;if(!playing)show('loading');open();status('Starting concert soundtrack…');if(ready){player.unMute();if(stopped)player.loadVideoById(tracks[index].id);else player.playVideo()}stopped=false}
 el('playlist-retry').onclick=retry;
 play.onclick=()=>{if(ready&&playing){wantsPlay=false;player.pauseVideo()}else start()};
 // Handle minimise separately from all stop actions, including legacy click handlers.
 el('music-close').addEventListener('click',event=>{event.preventDefault();event.stopImmediatePropagation();dismiss()},true);
 el('playlist-minimise').onclick=dismiss;
 miniTab.onclick=()=>{open();panel.focus({preventScroll:true})};
 el('playlist-stop').onclick=()=>{stop();miniTab.focus({preventScroll:true})};
 el('playlist-next').onclick=()=>select(index+1,true,false);
 el('playlist-prev').onclick=()=>{if(ready&&player.getCurrentTime()>3){player.seekTo(0,true);wantsPlay=true;player.playVideo()}else select(index-1,true,false)};
 document.addEventListener('pointerdown',event=>{if(expanded&&!panel.contains(event.target)&&!miniTab.contains(event.target))close()});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&expanded)dismiss()});
 // YouTube playback pauses in a background browser tab, then carries on from the
 // same point when the visitor returns. Only Stop ends the song.
 document.addEventListener('visibilitychange',()=>{
  if(!ready)return;
  if(document.hidden){if(playing||wantsPlay){resumeOnReturn=true;player.pauseVideo()}}
  else if(resumeOnReturn){resumeOnReturn=false;wantsPlay=true;player.playVideo()}
 });
 window.EXOPlaylist={play:start,concert:startConcert,close,stop,toggle:()=>expanded?close():open()};render();close();
 // Initialise YouTube only when the visitor opens the visible player.
})();
