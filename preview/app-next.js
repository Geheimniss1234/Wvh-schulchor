/* WvH Schulchor - geschuetzte Supabase-Testanwendung. Keine geheimen Schluessel im Browser. */
'use strict';
const CONFIG = Object.freeze({
  url: 'https://hflusfleveiozdbvkabw.supabase.co',
  publishableKey: 'sb_publishable_P_gQK1ulprApFntcknFB8A_b812Q40P'
});
const $ = (id) => document.getElementById(id);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDate = (d) => d ? new Date(d).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'}) : '';
const errText = (e) => (e && e.message) ? e.message : String(e);
const humanDuration = sec => String(Math.floor(sec/60)).padStart(2,'0')+':'+String(Math.floor(sec%60)).padStart(2,'0');
const cleanFilename = s => String(s||'').replace(/[^a-z0-9_.-]/gi,'_').slice(0,70);
const allowedMimes = new Set(['audio/webm','audio/mp4','audio/mpeg','audio/wav','audio/x-wav','audio/ogg','video/mp4','video/webm']);
const maxUpload = 48 * 1024 * 1024;
let sb = null;
const state = {user:null,profile:null,page:'songs',songs:[],people:[],assignments:[],recs:[],counts:[],songId:null,
  pending:null,mediaUrl:null,mediaPath:null,mediaSongId:null,deviceId:'',recorder:null,videoRecorder:null,videoStream:null,videoPreview:false,pcmCapture:null,stream:null,timer:null,started:0,countdownActive:false,
  recordPreload:null,recordMediaBlobUrl:null,guideSource:null,guideGain:null,guideFile:null,guideRecId:null,guides:[],guidesAvailable:false,trackFile:null,studioTracks:[],studioSources:[],audioContext:null,loading:false,initializing:false};

function notify(message,error=false){const el=$('message');el.hidden=false;el.className='toast'+(error?' error':'');el.textContent=message;}
function clearNotice(){$('message').hidden=true;}
function throwIfError(result){if(result.error)throw result.error;return result.data;}
function isTeacher(){return state.profile?.role==='teacher';}
function findSong(id=state.songId){return state.songs.find(x=>x.id===id);}
function canRecord(song){return song?.status==='active' && state.assignments.some(a=>a.student_id===state.user?.id && a.song_id===song.id);}
function myRecs(songId){return state.recs.filter(r=>r.student_id===state.user?.id && (!songId||r.song_id===songId));}
function counts(song){const n=state.counts.find(c=>c.song_id===song.id);return n ? `${n.submitted_count} Aufnahmen · ${n.singer_count} Singende` : 'Aufnahmezahl noch nicht verfügbar';}
function pill(song){const d={active:['Zum Einsingen',''],draft:['Entwurf','warn'],finished:['Abgeschlossen','done']}[song.status]||['Unbekannt',''];return `<span class="pill ${d[1]}">${d[0]}</span>`;}
function mediaIsVideo(path,mime){if(mime)return mime.startsWith('video/');return /\.(mp4|mov)$/i.test(path||'');}
function roleShell(content){const nav=isTeacher()?[
  ['songs','Lieder'],['record','Selbst einsingen'],['mine','Meine Aufnahmen'],['people','Schülerkonten'],['submissions','Eingänge'],['studio','Tonstudio'],['account','Mein Konto']
]:[['songs','Meine Lieder'],['record','Einsingen'],['mine','Meine Abgaben'],['account','Mein Konto']];
  return `<div class="shell"><aside class="sidebar"><div class="identity"><b>${esc(state.profile?.display_name||state.profile?.username||'Schulchor')}</b><small>${isTeacher()?'Lehrkraft':'Schüler/in'}</small><small>${esc(state.user?.email||'')}</small></div><div class="nav-buttons">${nav.map(([key,label])=>`<button data-page="${key}" class="${state.page===key?'active':''}">${label}</button>`).join('')}</div><div class="logout-area"><button type="button" class="logout-button" data-action="logout" aria-label="Vom Schulchor abmelden"><span aria-hidden="true">↪</span> Abmelden</button></div></aside><div class="content">${content}</div></div>`;}
function loginView(){return `<section class="panel centered"><h2>Willkommen im Schulchor</h2><p class="muted">Melde dich mit deinen persönlichen Schulchor-Zugangsdaten an. Schüler und Lehrkräfte erhalten automatisch die passende Ansicht.</p><form id="loginForm" class="stack"><div><label for="loginEmail">E-Mail-Adresse</label><input type="email" id="loginEmail" name="email" required autocomplete="username" placeholder="name@schule.de"></div><div><label for="loginPassword">Schulchor-Passwort</label><input type="password" id="loginPassword" name="password" required autocomplete="current-password"></div><button class="button" type="submit">Anmelden</button></form><p class="tiny muted">Neue Konten erstellt Frau Nolte. Keine öffentliche Registrierung. Das Passwort ist ein eigenes Schulchor-Passwort, nicht das Microsoft-365-Passwort.</p><button type="button" class="button-secondary" data-action="request-reset">Passwort vergessen?</button></section>`;}
function accountView(){
  return '<section class="panel"><h2>Mein Konto</h2><p><b>'+esc(state.profile?.display_name||state.profile?.username)+'</b></p><p>E-Mail: '+esc(state.user?.email||'')+'</p><p>Rolle: '+(isTeacher()?'Lehrkraft':'Schüler/in')+'</p><h3>Passwort ändern</h3><form id="changePasswordForm" class="stack"><label for="currentPassword">Bisheriges Schulchor-Passwort</label><input id="currentPassword" type="password" name="currentPassword" autocomplete="current-password" required><label for="newPassword">Neues Passwort (mindestens 12 Zeichen)</label><input id="newPassword" type="password" name="newPassword" autocomplete="new-password" minlength="12" required><label for="repeatPassword">Neues Passwort wiederholen</label><input id="repeatPassword" type="password" name="repeatPassword" autocomplete="new-password" minlength="12" required><button type="submit" class="button">Passwort ändern</button></form><hr><h3>Passwort vergessen?</h3><p class="tiny muted">Bestehende Passwörter können aus Sicherheitsgründen nicht angezeigt werden. Einen neuen Zugang kannst du über einen Link an deine registrierte E-Mail-Adresse anfordern.</p><button type="button" class="button-secondary" data-action="request-reset">Link zum Zurücksetzen anfordern</button></section>';
}
function validateNewPassword(form){const p=form.elements.newPassword.value;if(p.length<12)throw Error('Das neue Passwort muss mindestens 12 Zeichen haben.');if(p!==form.elements.repeatPassword.value)throw Error('Die neuen Passwörter stimmen nicht überein.');return p;}
async function changePassword(form){
  if(state.accountBusy)return;const next=validateNewPassword(form),old=form.elements.currentPassword.value;
  if(next===old)throw Error('Bitte ein neues, anderes Passwort wählen.');
  const owner=state.user?.id,email=state.user?.email,btn=form.querySelector('button[type="submit"]');
  if(!owner||!email)throw Error('Bitte zuerst anmelden.');
  state.accountBusy=true;btn.disabled=true;
  try{
    await verifiedOwner(owner);
    const {data,error}=await sb.auth.signInWithPassword({email,password:old});
    if(error||data?.user?.id!==owner)throw Error('Bisheriges Passwort stimmt nicht oder Anmeldung fehlgeschlagen.');
    await verifiedOwner(owner);
    throwIfError(await sb.auth.updateUser({password:next}));
    form.reset();notify('Dein Passwort wurde geändert.');
  }finally{state.accountBusy=false;btn.disabled=false;form.elements.currentPassword.value='';}
}
async function requestPasswordReset(){
  const email=String(state.user?.email||$('loginEmail')?.value||'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Bitte zuerst deine vollständige E-Mail-Adresse eingeben.');
  const redirectTo=location.origin+location.pathname;
  const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo});
  if(error)throw Error('Der Reset-Link konnte nicht angefordert werden. Bitte technische Betreuung kontaktieren.');
  notify('Falls ein Konto mit dieser Adresse besteht und der E-Mail-Versand eingerichtet ist, erhältst du einen Link zum Zurücksetzen.');
}
function recoveryView(){
  return '<section class="panel centered"><h2>Neues Passwort vergeben</h2><p class="tiny muted">'+esc(state.recoveryEmail||'')+'</p><form id="recoverPasswordForm" class="stack"><label for="newPassword">Neues Passwort (mindestens 12 Zeichen)</label><input type="password" id="newPassword" name="newPassword" minlength="12" required autocomplete="new-password"><label for="repeatPassword">Passwort wiederholen</label><input type="password" id="repeatPassword" name="repeatPassword" minlength="12" required autocomplete="new-password"><button type="submit" class="button">Neues Passwort speichern</button></form><p><a href="'+esc(location.pathname)+'">Abbrechen</a></p></section>';
}
async function recoverPassword(form){
  if(state.accountBusy||!state.recoveryUser)throw Error('Dieser Reset-Link ist nicht mehr gültig.');
  const next=validateNewPassword(form),btn=form.querySelector('button[type="submit"]');state.accountBusy=true;btn.disabled=true;
  try{const user=throwIfError(await sb.auth.getUser())?.user;if(user?.id!==state.recoveryUser)throw Error('Reset-Sitzung ungültig. Bitte einen neuen Link anfordern.');
    throwIfError(await sb.auth.updateUser({password:next}));form.reset();await sb.auth.signOut({scope:'local'});state.recoveryUser=null;$('app').innerHTML='<section class="panel centered"><h2>Passwort geändert</h2><p>Du kannst dich jetzt mit deinem neuen Passwort anmelden.</p><a class="button" href="'+esc(location.pathname)+'">Zur Anmeldung</a></section>';
  }finally{state.accountBusy=false;btn.disabled=false;}
}
function songsView(){let songs=isTeacher()?state.songs:state.songs.filter(s=>state.assignments.some(a=>a.song_id===s.id&&a.student_id===state.user?.id));
  const intro=isTeacher()?`<div class="row between"><div><h2>Alle Lieder</h2><p class="muted">Neue Lieder erstellen, Begleitung hochladen und Schüler zuweisen.</p></div><button class="button" data-action="new-song">+ Neues Lied</button></div>`:
  `<h2>Meine Lieder</h2><p class="muted">Hier siehst du, was du noch einsingen sollst und was du bereits abgegeben hast.</p>`;
  return intro+`<div class="cards">${songs.map(s=>{const count=myRecs(s.id).length;const finished=s.status==='finished';const stateText=isTeacher()?counts(s):finished?'Abgeschlossen':count?`Schon ${count} Aufnahme(n) abgegeben`:'Noch nicht eingesungen';return `<article class="song-card">${pill(s)}<h3>${esc(s.title)}</h3><p class="muted">${esc(songNotes(s)||'Gemeinsam ein Lied aufnehmen.')}</p><p><b>${esc(stateText)}</b></p>${s.accompaniment_path?'<p class="tiny">♪ Begleitmusik/Video vorhanden</p>':'<p class="tiny muted">Noch keine Begleitung</p>'}<button class="button" data-open-song="${esc(s.id)}">${isTeacher()?'Verwalten':finished?'Ansehen':'Zum Lied'}</button></article>`}).join('')}</div>${songs.length?'':'<div class="panel">Noch keine zugewiesenen Lieder.</div>'}`;}
function newSongView(){return `<div class="row"><button class="button-secondary" data-page="songs">← Zurück</button></div><section class="panel"><h2>Neues Lied erstellen</h2><form id="songCreateForm" class="stack"><div><label for="songTitle">Liedtitel</label><input id="songTitle" name="title" required maxlength="150" placeholder="Titel des Liedes"></div><div><label for="songDesc">Hinweise für Schüler</label><textarea name="description" maxlength="1500" placeholder="Zum Beispiel: Kopfhörer verwenden"></textarea></div><div><label for="songStatus">Status</label><select name="status"><option value="draft">Entwurf – noch nicht sichtbar</option><option value="active">Aktiv – zum Einsingen</option></select></div><button class="button">Lied erstellen</button></form></section>`;}
function manageSongView(){const song=findSong();if(!song)return `<p>Lied nicht gefunden.</p>`;
  const assigned=new Set(state.assignments.filter(a=>a.song_id===song.id).map(a=>a.student_id));
  const opts=state.people.filter(p=>p.role==='student');
  return `<div class="row"><button class="button-secondary" data-page="songs">← Lieder</button></div><h2>${esc(song.title)}</h2><p class="muted">${esc(songNotes(song))}</p><section class="panel"><h3>Veröffentlichung</h3><div class="row"><select id="songStatusEdit" class="song-select"><option value="draft" ${song.status==='draft'?'selected':''}>Entwurf</option><option value="active" ${song.status==='active'?'selected':''}>Zum Einsingen freigeben</option><option value="finished" ${song.status==='finished'?'selected':''}>Abgeschlossen</option></select><button class="button-secondary" data-action="save-song-status">Speichern</button></div></section>
  <section class="panel"><h3>Liedtext (Lyrics)</h3><p class="muted">Einmal eingeben, danach erscheint er automatisch beim Einsingen dieses Liedes.</p><textarea id="songLyricsEdit" rows="9" maxlength="12000" style="width:100%" placeholder="Hier den Liedtext einfügen">${esc(songLyrics(song))}</textarea><p><button class="button-secondary" data-action="save-lyrics">Liedtext speichern</button></p></section><section class="panel"><h3>Begleitmusik oder Video hochladen</h3><p class="muted">MP3, WAV, M4A, OGG, WEBM oder MP4. Schüler können die Begleitung beim Einsingen hören oder ein Video mitlesen. Dateien bis 48 MB. Größere Videos werden in unterstützten Browsern automatisch verkleinert; dies kann so lange wie das Video dauern.</p><div class="dropzone" id="uploadZone"><b>Datei hierherziehen</b><p>oder</p><input id="mediaFile" type="file" accept="audio/*,video/mp4,video/webm"><p id="mediaSelection" class="tiny muted">Noch keine Datei ausgewählt</p><button class="button" data-action="upload-media" type="button">Begleitung hochladen</button></div><div id="mediaArea">${song.accompaniment_path?'<p class="tiny">Gespeicherte Begleitung wird geladen …</p>':'<p class="muted">Noch keine Datei hochgeladen.</p>'}</div></section>
  <section class="panel"><h3>Wer singt mit?</h3><p class="muted">Wähle Frau Nolte und die Schüler aus, die dieses Lied einsingen sollen.</p><div class="checkbox-list"><div class="checkbox-row"><input type="checkbox" class="assignBox" id="assign_teacher" value="${esc(state.user.id)}" ${assigned.has(state.user.id)?'checked':''}><label for="assign_teacher">${esc(state.profile?.display_name||'Frau Nolte')} (ich selbst)</label></div>${opts.map(p=>`<div class="checkbox-row"><input type="checkbox" class="assignBox" id="assign_${esc(p.id)}" value="${esc(p.id)}" ${assigned.has(p.id)?'checked':''}><label for="assign_${esc(p.id)}">${esc(p.display_name||p.username||'Schüler')}</label></div>`).join('')}</div><p><button class="button-secondary" data-action="save-assignments">Zuweisungen speichern</button></p></section><section class="panel"><h3>Lied entfernen</h3><p class="muted tiny">Nach Bestätigung werden das Lied, alle zugehörigen Aufnahmen, Begleitdateien und Zuweisungen endgültig gelöscht. Andere Lieder und Schülerkonten bleiben bestehen.</p><button class="button-delete-subtle" data-action="delete-song">Löschen</button></section>`;}
function peopleView(){const students=state.people.filter(p=>p.role==='student');return `<h2>Schülerkonten</h2><p class="tiny muted">Mit „Schüler hinzufügen“ links wird ein neues Konto erstellt. Beim Deaktivieren bleiben Konten und Aufnahmen erhalten. Löschen ist nur ohne Aufnahmen möglich.</p><p class="muted">Frau Nolte verwaltet die Zugänge. Das Passwort wird sicher erzeugt und nur unmittelbar nach Erstellung oder Zurücksetzung angezeigt.</p><p class="tiny muted">Aus Sicherheitsgründen lassen sich bestehende Passwörter nicht anzeigen. Mit „Passwort neu vergeben“ kann Frau Nolte ein neues Passwort erzeugen und einmalig sehen. Das bisherige Passwort wird dabei ungültig.</p><div class="two-col"><section class="panel"><h3>Schüler hinzufügen</h3><form id="createStudentForm" class="stack"><div><label for="newStudentName">Anzeigename</label><input id="newStudentName" name="name" required maxlength="70" placeholder="Vorname oder Kürzel"></div><div><label for="newStudentEmail">E-Mail-Adresse des Schülers</label><input id="newStudentEmail" name="email" type="email" required autocomplete="off" placeholder="schule@example.de"></div><button class="button">Zugang erstellen</button></form><p class="tiny muted">Für diese erste Version erfolgt die Anmeldung mit E-Mail + zugeteiltem Passwort. Für Benutzername-ohne-E-Mail wäre eine zusätzliche gesicherte Zuordnung nötig.</p><div id="studentCreated"></div></section><section class="panel"><h3>Vorhandene Konten (${students.length})</h3>${students.length?students.map(p=>`<div class="list-row"><b>${esc(p.display_name||p.username)}</b> ${p.is_active===false?'<span class="pill">Deaktiviert</span>':''}<div class="tiny muted">${esc(p.login_email||'')}</div><div class="row"><button class="button-secondary" data-reset-student="${esc(p.id)}" ${p.is_active===false?'disabled title="Bitte erst reaktivieren"':''}>Passwort neu vergeben</button><button class="button-secondary" data-toggle-student="${esc(p.id)}">${p.is_active===false?'Reaktivieren …':'Deaktivieren …'}</button><button class="button-delete-subtle" data-delete-student="${esc(p.id)}" title="Schülerkonto nach Bestätigung löschen">Löschen</button></div></div>`).join(''):'Noch keine Schülerkonten.'}</section></div>`;}
function studentSongView(){const song=findSong();if(!song)return `<p>Bitte wähle erst ein Lied.</p>`;const mine=myRecs(song.id).length;return `<div class="row"><button class="button-secondary" data-page="songs">← Meine Lieder</button></div><section class="panel"><h2>${esc(song.title)}</h2>${pill(song)}<p>${esc(songNotes(song)||'')}</p><p><b>${mine} eigene Abgabe(n)</b> · ${esc(counts(song))}</p>${song.accompaniment_path?'<p>Frau Nolte hat eine Begleitung bereitgestellt.</p>':'<div class="notice">Für dieses Lied wurde noch keine Begleitung hochgeladen.</div>'}<div class="row">${song.status==='active'?`<button class="button" data-action="go-record">Jetzt einsingen</button>`:''}<button class="button-secondary" data-page="mine">Meine Abgaben</button></div></section>`;}

const lyricsTag='\n\n[WVH_LYRICS]\n';
function songLyrics(s){return (s?.description||'').split(lyricsTag).slice(1).join(lyricsTag).trim();}
function songNotes(s){return (s?.description||'').split(lyricsTag)[0];}
function lyricsMarkup(s){const words=songLyrics(s);return '<div class="panel" style="margin:12px 0"><button type="button" class="button-secondary" data-action="toggle-lyrics">♫ Liedtext ein-/ausblenden (beim Einsingen sichtbar)</button><div id="lyricsPanel" style="margin-top:12px;max-width:640px;max-height:42vh;overflow-y:auto;overscroll-behavior:contain;position:sticky;top:8px;background:var(--surface,#fff);padding:14px;border:1px solid #e5ded2;border-radius:12px;z-index:2"><h3>Liedtext: '+esc(s.title)+'</h3><div style="white-space:pre-wrap;line-height:1.7;font-size:clamp(17px,2.4vw,24px)">'+(words?esc(words):'Frau Nolte kann den Liedtext beim Lied hinterlegen.')+'</div></div></div>';}
async function saveLyrics(){if(!isTeacher())throw Error('Nur die Lehrkraft darf Liedtexte ändern.');const s=findSong();if(!s)return;const words=($('songLyricsEdit')?.value||'').trim();if(words.length>12000)throw Error('Der Liedtext ist zu lang.');const description=songNotes(s)+(words?lyricsTag+words:'');throwIfError(await sb.from('songs').update({description}).eq('id',s.id));await refresh();notify('Liedtext für alle gespeichert.');}

function recordView(){let songs=state.songs.filter(s=>canRecord(s));let selected=songs.find(s=>s.id===state.songId)||songs[0];if(selected)state.songId=selected.id;
  return `<h2>${isTeacher()?'Selbst einsingen':'Deine Stimme einsingen'}</h2><p class="muted">Drei Schritte: Begleitung anhören, aufnehmen, kontrollieren und abgeben.</p>${songs.length?`<section class="panel"><label for="recSongSelect">Welches Lied?</label><select id="recSongSelect" class="song-select">${songs.map(s=>`<option value="${esc(s.id)}" ${s.id===state.songId?'selected':''}>${esc(s.title)}</option>`).join('')}</select><div id="recMedia"><p class="muted">Begleitung wird geladen …</p></div>${lyricsMarkup(selected)}${guideMarkup(selected)}<label for="micSelect">Mikrofon</label><div class="row"><select id="micSelect" class="song-select"><option value="">Standardmikrofon</option></select><button class="button-secondary" data-action="refresh-mics">Mikrofone anzeigen</button></div><div class="panel" style="margin:14px 0"><label><input type="checkbox" id="cameraEnabled" checked> Kamera mitaufnehmen (freiwillig)</label><p class="tiny muted">Wenn aktiviert, werden Bild und Gesang gleichzeitig in einem Video mit Ton aufgenommen. Deine Gesangsspur wird zusätzlich als Audio gespeichert. Bei der Abgabe werden Video und Ton geschützt an Frau Nolte übertragen. Die Kamera ist vorausgewählt, wird aber erst beim Test oder Aufnahmestart nach deiner Browser-Freigabe aktiviert. Entferne den Haken für reine Tonaufnahmen.</p><video id="cameraPreview" autoplay muted playsinline style="display:none;width:100%;max-width:380px;border-radius:12px;background:#111" aria-label="Kameravorschau"></video>${festivePicker()}</div><div class="mic-stage" id="micStage"><div id="recLive">Bereit zur Aufnahme</div><div class="timer" id="recTimer">00:00</div><p class="tiny muted">Nach 3 Sekunden Countdown startet die Aufnahme. Mit Begleitmusik enden Kamera und Tonaufnahme gemeinsam automatisch 5 Sekunden nach dem Lied. Ohne Begleitmusik und Gesangshilfe beendest du selbst. Benutze Kopfhörer.</p><button class="button" id="startRecording" data-action="start-record">● Aufnahme starten</button><button class="button-danger hidden" id="stopRecording" data-action="stop-record">■ Aufnahme beenden</button></div><div id="reviewArea"></div><p class="tiny muted">Du bist angemeldet als <b>${esc(state.profile.display_name||state.profile.username)}</b> (${esc(state.user.email||'')}).</p></section>` :'<div class="notice">'+(isTeacher()?'Bitte zuerst ein Lied zum Einsingen freigeben.':'Du hast gerade kein aktives Lied zum Einsingen. Frau Nolte kann dir eines zuweisen.')+'</div>'}`;}
function trackName(r){return r.track_label?String(r.track_label):'';}
function importMarkup(){const active=state.songs.filter(s=>s.status==='active');return `<section class="panel"><h3>+ Tonspur importieren</h3><p class="muted">Eine externe Gesangsspur für ein aktives Lied hinzufügen. Sie erscheint auch im Tonstudio.</p>${active.length?`<label for="importSong">Lied</label><select id="importSong" class="song-select">${active.map(s=>`<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('')}</select><label for="importLabel">Bezeichnung der Spur</label><input id="importLabel" maxlength="90" placeholder="z. B. Sopran oder Alt"><label for="importTrack">Audiodatei (MP3, WAV, M4A, OGG, WEBM)</label><input type="file" id="importTrack" accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"><button class="button" data-action="import-track">Tonspur importieren</button>`:'<p>Bitte zuerst ein Lied zum Einsingen freigeben.</p>'}</section>`;}
function guideApprovalButton(r){
  if(!isTeacher()||!state.guidesAvailable)return '';
  const published=state.guides.some(g=>g.recording_id===r.id);
  if(!published&&(r.status==='rejected'||!r.audio_path))return '';
  return '<button type="button" class="button-secondary" data-guide-toggle="'+esc(r.id)+'">'+(published?'Gesangshilfe freigegeben · zurücknehmen':'Als Gesangshilfe freigeben')+'</button>';
}
async function toggleGuideApproval(id){
  if(!isTeacher())throw Error('Nur Lehrkräfte können Gesangshilfen freigeben.');
  const r=state.recs.find(x=>x.id===id);if(!r)throw Error('Aufnahme nicht gefunden.');
  const owner=state.user.id;await verifiedOwner(owner);
  if(state.guides.some(g=>g.recording_id===id)){
    if(!confirm('Diese Gesangshilfe für die Mitsingenden zurücknehmen? Bereits gespeicherte Kopien können dadurch nicht entfernt werden.'))return;
    throwIfError(await sb.from('recording_guides').delete().eq('recording_id',id));
    await refresh();notify('Freigabe zurückgenommen.');return;
  }
  if(r.status==='rejected')throw Error('Abgelehnte Aufnahmen können nicht als Gesangshilfe freigegeben werden.');
  const label=prompt('Bezeichnung für die Übungsstimme (Name nur bei entsprechender Einwilligung):',r.track_label||'Übungsstimme');if(label===null)return;
  const trimmed=label.trim();if(!trimmed||trimmed.length>100)throw Error('Bitte eine Bezeichnung mit 1–100 Zeichen eingeben.');
  if(!confirm('Nur die Audiospur wird für die diesem aktiven Lied zugewiesenen Personen freigegeben. Sie können sie beim Üben anhören und technisch auch speichern. Kameravideos bleiben geschützt. Bestätige nur, wenn die notwendige Freigabe/Einwilligung der Schule und der betroffenen Person vorliegt.'))return;
  await verifiedOwner(owner);
  throwIfError(await sb.from('recording_guides').insert({recording_id:r.id,song_id:r.song_id,audio_path:r.audio_path,label:trimmed,reference_lead_ms:r.reference_lead_ms||0}));
  await refresh();notify('Die Stimme wurde als Gesangshilfe freigegeben.');
}
function submissionRows(arr,own=false){let rows=arr;return `${rows.length?rows.map(r=>{let s=state.songs.find(x=>x.id===r.song_id),p=state.people.find(x=>x.id===r.student_id);return `<div class="list-row"><div class="row between"><div><b>${esc(s?.title||'Lied')}</b> · ${esc(p?.display_name||p?.username||(own?'Du':'Schüler'))}${r.track_label?' · '+esc(trackName(r)):''}<div class="tiny muted">${fmtDate(r.created_at)}</div></div><span class="pill">${r.status==='accepted'?'Angenommen':r.status==='rejected'?'Noch einmal einsingen':'Eingegangen'}</span></div><div class="row"><button class="button-secondary" data-listen="${esc(r.id)}">${r.video_path?'Ansehen / anhören':'Anhören'}</button><button class="button-secondary" data-download-audio="${esc(r.id)}">Ton herunterladen</button>${r.video_path?`<button class="button-secondary" data-download-video="${esc(r.id)}">Video herunterladen</button>`:''}${guideApprovalButton(r)}${own&&isTeacher()?`<button type="button" class="button-delete-subtle" data-delete-own-recording="${esc(r.id)}">Löschen</button>`:''}${!own?`<select class="song-select" data-rec-status="${esc(r.id)}"><option value="submitted" ${r.status==='submitted'?'selected':''}>Eingegangen</option><option value="accepted" ${r.status==='accepted'?'selected':''}>Angenommen</option><option value="rejected" ${r.status==='rejected'?'selected':''}>Bitte erneut</option></select><button class="button-secondary" data-save-rec-status="${esc(r.id)}">Status speichern</button>`:''}${!own&&isTeacher()?`<button type="button" class="button-secondary" style="border:1px solid #bd3636;color:#a11e1e;font-weight:700" data-delete-incoming-recording="${esc(r.id)}">Aufnahme löschen</button>`:''}</div><div id="audio_${esc(r.id)}"></div></div>`}).join(''):'Hier sind noch keine Aufnahmen.'}`;}
function singerName(r){const p=state.people.find(x=>x.id===r.student_id);return p?.display_name||p?.username||(r.student_id===state.user?.id?state.profile?.display_name:'Schüler/in')||'Schüler/in';}
function submissionsView(own=false){
  const arr=own?myRecs():state.recs;
  const groups=new Map();for(const r of arr){if(!groups.has(r.song_id))groups.set(r.song_id,[]);groups.get(r.song_id).push(r);}
  const title=id=>state.songs.find(s=>s.id===id)?.title||'Unbekanntes Lied';
  const cards=[...groups].sort(([a],[b])=>title(a).localeCompare(title(b),'de')).map(([id,recs])=>{
    recs.sort((a,b)=>singerName(a).localeCompare(singerName(b),'de')||String(b.created_at||'').localeCompare(String(a.created_at||'')));
    const videos=recs.filter(r=>r.video_path).length;
    return '<details class="panel" style="margin:12px 0" '+(groups.size===1?'open':'')+'><summary style="cursor:pointer;font-size:1.1em;font-weight:700">📁 '+esc(title(id))+' · '+recs.length+' Aufnahme(n) · '+videos+' Video(s)</summary><div style="margin-top:12px">'+submissionRows(recs,own)+'</div></details>';
  }).join('');
  return '<h2>'+(own?(isTeacher()?'Meine Aufnahmen':'Meine Abgaben'):'Eingänge')+'</h2><p class="muted">'+(own?'Deine Abgaben, nach Lied sortiert.':'Liedordner öffnen: Aufnahmen sind nach Namen und Datum sortiert.')+'</p>'+(!own&&isTeacher()?importMarkup():'')+(cards||'<section class="panel">Noch keine Aufnahmen.</section>');
}
function studioView(){let songs=state.songs.filter(s=>state.recs.some(r=>r.song_id===s.id));let song=songs.find(s=>s.id===state.songId)||songs[0];if(song)state.songId=song.id;let tracks=state.recs.filter(r=>r.song_id===state.songId);return `<h2>Tonstudio</h2><div class="notice"><b>Zeitliche Ausrichtung:</b> Aufnahmen mit Begleitmusik erhalten eine automatische Startzeit-Korrektur. Zusätzlich kannst du Spuren manuell verschieben. Geräte-Latenz und musikalische Einsätze werden noch nicht automatisch analysiert.</div><section class="panel">${songs.length?`<label for="studioSong">Lied</label><select id="studioSong" class="song-select">${songs.map(s=>`<option value="${esc(s.id)}" ${s.id===state.songId?'selected':''}>${esc(s.title)}</option>`).join('')}</select><h3 style="margin-top:20px">Stimmen (${tracks.length}) · ${tracks.filter(r=>r.video_path).length} Videos</h3><p class="tiny muted">Lautstärke kannst du während der Wiedergabe ändern. Zeitkorrekturen und die Auswahl der Stimmen werden beim nächsten Start übernommen.</p><div id="mixerTracks">${tracks.map(r=>{let p=state.people.find(x=>x.id===r.student_id);return `<div class="mixer-track"><div><label><input type="checkbox" id="include_${esc(r.id)}" checked> Stimme verwenden</label><br><b>${esc(p?.display_name||p?.username||'Schüler')}${r.track_label?' · '+esc(trackName(r)):''}</b><div class="tiny muted">${fmtDate(r.created_at)} · ${r.video_path?'Video vorhanden':'Nur Audio'}</div>${r.video_path?`<button class="button-secondary" data-download-video="${esc(r.id)}">Video herunterladen</button>`:''}</div><div><label for="gain_${esc(r.id)}">Lautstärke <span id="gainlabel_${esc(r.id)}">80 %</span></label><input id="gain_${esc(r.id)}" type="range" min="0" max="150" value="80" data-gain="${esc(r.id)}"></div><div><label for="offset_${esc(r.id)}">Manuelle Korrektur (ms) · Auto: ${-Number(r.reference_lead_ms||0)} ms</label><input id="offset_${esc(r.id)}" type="number" min="-10000" max="10000" step="10" value="0" data-offset="${esc(r.id)}"></div></div>`}).join('')}</div><p class="tiny muted">Die gespeicherte automatische Startkorrektur wird zusätzlich zur manuellen Eingabe berücksichtigt. Positive manuelle Werte starten später; negative schneiden den Anfang ab. Neue Audio-Playbacks und Gesangshilfen starten auf einer gemeinsamen Audio-Uhr. Die automatische Korrektur schätzt den Wiedergabebeginn; alte Aufnahmen, Mikrofon-Latenz und musikalische Einsätze können eine manuelle Korrektur benötigen.</p>${song?.accompaniment_path?`<p><label><input type="checkbox" id="includeAccompaniment" checked> Begleitmusik im fertigen Lied mitmischen</label></p>`:''}<div class="row"><button class="button" data-action="play-mix">▶ Mix anhören</button><button class="button-secondary" data-action="stop-mix">■ Stopp</button><button class="button-secondary" data-action="export-mix">Mix als WAV herunterladen</button><button class="button" data-action="export-video">Chorvideo exportieren</button><button class="button-secondary" data-action="cancel-video" id="cancelVideoExport" hidden>Videoexport abbrechen</button></div><p id="studioStatus" class="muted" aria-live="polite"></p><canvas id="videoMixCanvas" width="1280" height="720" style="width:100%;max-width:720px;border-radius:12px;background:#111" hidden></canvas>`:'Noch keine eingereichten Aufnahmen.'}</section>`;}
function render(){stopMix();releaseRecordMedia();stopGuide();state.guideFile=null;state.guideRecId=null;festiveStop();if(!state.user){$('app').innerHTML=loginView();return;}if(!state.profile){$('app').innerHTML='<section class="panel"><h2>Profil nicht gefunden</h2><p>Für dieses Konto ist noch kein Schulchor-Profil eingerichtet. Bitte Frau Nolte benachrichtigen.</p><button class="button" data-action="logout">Abmelden</button></section>';return;}
  const teacher=isTeacher();if(!teacher&&!['songs','song','record','mine','account'].includes(state.page))state.page='songs';let body='';
  switch(state.page){case 'songs':body=songsView();break;case 'song':body=teacher?manageSongView():studentSongView();break;case 'new-song':body=teacher?newSongView():songsView();break;case 'people':body=teacher?peopleView():songsView();break;case 'record':body=recordView();break;case 'mine':body=submissionsView(true);break;case 'submissions':body=submissionsView(false);break;case 'studio':body=studioView();break;case 'account':body=accountView();break;default:body=songsView()}
  $('app').innerHTML=roleShell(body);
  if(state.page==='song'&&teacher)setupMediaDrop();
  if(state.page==='record'&&findSong()){state.recordPreload=loadMedia(findSong(),'recMedia');state.recordPreload.catch(e=>{if(state.page==='record')notify('Begleitung konnte nicht geladen werden: '+errText(e),true);});}else if(state.page==='song'&&teacher&&findSong())loadMedia(findSong(),'mediaArea').catch(e=>notify('Begleitung konnte nicht geladen werden: '+errText(e),true));
  if(state.page==='record'){festiveButtons();refreshMics(false).catch(()=>{});}
  if(state.page==='record'&&state.pending?.songId===state.songId)renderReview();
  if(state.page==='studio')state.studioTracks=[];
}
async function refresh(){if(!state.user)return;const owner=state.user.id;state.loading=true;try{
  const profile=throwIfError(await sb.from('profiles').select('id,username,display_name,role,login_email,is_active').eq('id',owner).single());
  if(state.user?.id!==owner)return;
  if(profile.id!==owner||profile.is_active===false||(profile.login_email&&String(profile.login_email).trim().toLowerCase()!==String(state.user.email||'').trim().toLowerCase()))throw Error('Anmeldedaten und Schulchor-Profil stimmen nicht überein. Bitte Frau Nolte informieren.');
  state.profile=profile;
  let [songs,assign,records,people,counts,guides]=await Promise.all([
    sb.from('songs').select('*').order('created_at',{ascending:false}),
    sb.from('assignments').select('id,song_id,student_id'),
    sb.from('recordings').select('*').order('created_at',{ascending:false}),
    isTeacher()?sb.from('profiles').select('id,username,display_name,role,login_email,is_active').order('created_at',{ascending:true}):Promise.resolve({data:[state.profile]}),
    sb.rpc('song_submission_counts'),
    sb.from('recording_guides').select('recording_id,song_id,audio_path,label,reference_lead_ms,created_at').order('created_at',{ascending:false})
  ]);
  if(state.user?.id!==owner)return;
  state.songs=throwIfError(songs)||[];state.assignments=throwIfError(assign)||[];state.recs=throwIfError(records)||[];state.people=throwIfError(people)||[];
  state.counts=counts.error?[]:(counts.data||[]);state.guidesAvailable=!guides.error;state.guides=guides.error?[]:(guides.data||[]);if(guides.error)console.warn('Gesangshilfen:',guides.error.message);
  if(counts.error)console.warn('Song counts RPC fehlt:',counts.error.message);
  if(state.songId&&!state.songs.some(s=>s.id===state.songId))state.songId=null;
  if(!state.songId&&state.songs.length)state.songId=state.songs[0].id;
  render();
}catch(e){if(state.user?.id!==owner)return;notify('Daten konnten nicht geladen werden: '+errText(e),true);$('app').innerHTML=`<section class="panel"><h2>Verbindung fehlgeschlagen</h2><p>${esc(errText(e))}</p><button class="button" data-action="retry">Erneut versuchen</button> <button class="button-secondary" data-action="logout">Abmelden</button></section>`;}finally{state.loading=false;}}
async function enterSession(session){const old=state.user?.id||null,now=session?.user?.id||null;if(old===now&&old!==null)return;abortVideoExport();stopMix();stopRecorder();clearPending();clearCustomBackground();releaseRecordMedia();stopGuide();state.user=session?.user||null;state.profile=null;state.page='songs';state.songs=[];state.people=[];state.assignments=[];state.recs=[];state.counts=[];state.guides=[];state.guidesAvailable=false;state.songId=null;if(now){$('app').innerHTML='<section class="panel centered">Daten werden geladen …</section>';await refresh();}else render();}
async function login(form){const email=form.elements.email.value.trim().toLowerCase(),password=form.elements.password.value;const btn=form.querySelector('button[type="submit"]');btn.disabled=true;try{const {error}=await sb.auth.signInWithPassword({email,password});if(error)throw error;form.elements.password.value='';clearNotice();}catch(e){notify('Anmeldung fehlgeschlagen. Bitte E-Mail und Passwort prüfen.',true);}finally{btn.disabled=false;}}
async function createSong(form){let title=form.elements.title.value.trim(),description=form.elements.description.value.trim(),status=form.elements.status.value;if(!title)throw Error('Titel fehlt');let {data,error}=await sb.from('songs').insert({title,description,status}).select('id').single();if(error)throw error;state.songId=data.id;state.page='song';await refresh();notify('Lied wurde erstellt.');}
async function saveSongStatus(){let s=findSong();if(!s)return;const status=$('songStatusEdit')?.value;throwIfError(await sb.from('songs').update({status}).eq('id',s.id));await refresh();notify('Liedstatus gespeichert.');}
async function saveAssignments(){const s=findSong();if(!s)return;const want=new Set(Array.from(document.querySelectorAll('.assignBox:checked')).map(el=>el.value));const existing=state.assignments.filter(a=>a.song_id===s.id);const old=new Set(existing.map(a=>a.student_id));let remove=existing.filter(a=>!want.has(a.student_id)).map(a=>a.id);let add=Array.from(want).filter(id=>!old.has(id)).map(student_id=>({song_id:s.id,student_id}));if(remove.length)throwIfError(await sb.from('assignments').delete().in('id',remove));if(add.length)throwIfError(await sb.from('assignments').insert(add));await refresh();notify('Zuweisungen gespeichert.');}
function mediaMarkup(url,path,mime){let attr=esc(url);return mediaIsVideo(path,mime)?`<video class="media" controls playsinline preload="metadata" src="${attr}"></video>`:`<audio class="media" controls preload="metadata" src="${attr}"></audio>`;}
function releaseRecordMedia(){state.recordBufferCache=null;if(state.recordMediaBlobUrl){URL.revokeObjectURL(state.recordMediaBlobUrl);state.recordMediaBlobUrl=null;}state.recordPreload=null;}
function waitMediaReady(media){
  if(media.readyState>=2)return Promise.resolve();
  return new Promise((ok,fail)=>{let timer;const clean=()=>{clearTimeout(timer);media.removeEventListener('loadeddata',ready);media.removeEventListener('canplay',ready);media.removeEventListener('error',bad);};
    const ready=()=>{clean();ok();},bad=()=>{clean();fail(Error('Begleitdatei konnte nicht vollständig geladen werden.'));};
    media.addEventListener('loadeddata',ready);media.addEventListener('canplay',ready);media.addEventListener('error',bad);timer=setTimeout(bad,20000);
  });
}
async function loadMedia(song,area){
  const target=$(area);if(!target)return;
  if(!song.accompaniment_path){target.innerHTML='<p class="muted">Noch keine Begleitung bereitgestellt. Die Aufnahme funktioniert auch ohne Begleitdatei.</p>';return;}
  const path=song.accompaniment_path;const {data,error}=await sb.storage.from('accompaniments').createSignedUrl(path,900);
  if(error)throw error;if(!target.isConnected||state.songId!==song.id)return;
  let url=data.signedUrl;
  if(area==='recMedia'){
    target.innerHTML='<p class="muted" role="status">Begleitmusik wird vollständig vorgeladen …</p>';
    const response=await fetch(url);if(!response.ok)throw Error('Begleitmusik konnte nicht heruntergeladen werden.');
    const blob=await response.blob();if(!blob.size)throw Error('Die Begleitdatei ist leer.');
    if(!target.isConnected||state.page!=='record'||state.songId!==song.id)return;
    url=URL.createObjectURL(blob);state.recordMediaBlobUrl=url;
  }
  target.innerHTML='<p><b>Begleitung</b> · <span class="tiny muted">'+(area==='recMedia'?'Vollständig vorgeladen':'Privater Speicher, zeitlich begrenzter Link')+'</span></p>'+mediaMarkup(url,path,song.accompaniment_mime)+'<p class="tiny muted">Die Wiedergabe startet bei einer Aufnahme automatisch von Anfang an. Kopfhörer verwenden.</p>'+(isTeacher()&&state.page==='song'?'<p><button type="button" class="button-delete-subtle" data-action="remove-song-media">Datei entfernen</button></p>':'');
  if(area==='recMedia'){const media=target.querySelector('audio,video');media.preload='auto';media.volume=Number($('backingVolume')?.value??80)/100;await waitMediaReady(media);}
  if(!target.isConnected)return;state.mediaUrl=url;state.mediaPath=path;state.mediaSongId=song.id;
}
function guideOptions(songId){
  const own=myRecs(songId),ownIds=new Set(own.map(r=>r.id));
  const shared=state.guides.filter(g=>g.song_id===songId&&!ownIds.has(g.recording_id));
  const item=(value,label)=>'<option value="'+esc(value)+'">'+esc(label)+'</option>';
  return '<option value="">Keine Gesangshilfe</option><optgroup label="Meine Aufnahmen">'+(own.length?own.map(r=>item('own:'+r.id,(r.track_label?r.track_label+' · ':'')+fmtDate(r.created_at))).join(''):'<option disabled>Noch keine eigene Aufnahme</option>')+'</optgroup><optgroup label="Freigegebene Stimmen anderer">'+(shared.length?shared.map(g=>item('shared:'+g.recording_id,g.label+' · '+fmtDate(g.created_at))).join(''):'<option disabled>'+(state.guidesAvailable?'Noch keine freigegebene Stimme':'Freigaben derzeit nicht verfügbar')+'</option>')+'</optgroup>';
}
function guideChoice(value,songId){
  const [kind,id]=String(value||'').split(':');
  if(kind==='own')return myRecs(songId).find(r=>r.id===id)||null;
  if(kind==='shared')return state.guides.find(g=>g.song_id===songId&&g.recording_id===id)||null;
  return null;
}
function guideMarkup(song){
  return '<section class="panel" style="margin:14px 0"><h3>Mehrstimmig einsingen</h3><label for="voiceLabel">Welche Stimme nimmst du auf?</label><select id="voiceLabel"><option value="">Stimme (ohne Bezeichnung)</option><option>1. Stimme</option><option>2. Stimme</option><option>3. Stimme</option><option>4. Stimme</option><option>Sopran</option><option>Alt</option><option>Tenor</option><option>Bass</option></select><h4>Gesangshilfe (freiwillig)</h4><p class="tiny muted">Wähle eine Tonspur von dir oder jemand anderem. Sie wird nur beim Einsingen abgespielt, nicht mit hochgeladen. Kopfhörer verwenden.</p><label for="guideOwn">Gesangshilfe aus vorhandenen Aufnahmen auswählen</label><select id="guideOwn" class="song-select">'+guideOptions(song.id)+'</select><p class="tiny muted">Eigene Aufnahmen und von Frau Nolte freigegebene Stimmen dieses Liedes. Andere Schüleraufnahmen und Kameravideos bleiben privat.</p><label for="guideFile">Oder Gesangshilfe aus Datei</label><input type="file" id="guideFile" accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"><div class="row"><button type="button" class="button-secondary" data-action="preview-guide">Gesangshilfe anhören</button><button type="button" class="button-secondary" data-action="stop-guide">Stopp</button><button type="button" class="button-secondary" data-action="clear-guide">Gesangshilfe entfernen</button></div><p id="guideStatus" class="tiny muted" aria-live="polite">Keine Gesangshilfe ausgewählt.</p><label for="backingVolume">Playback-Lautstärke</label><input id="backingVolume" type="range" min="0" max="100" value="80"><label for="guideVolume">Gesangshilfe-Lautstärke</label><input id="guideVolume" type="range" min="0" max="100" value="60"></section>';
}
function stopGuide(){state.guidePreviewToken=null;if(state.guideSource){try{state.guideSource.onended=null;state.guideSource.stop();state.guideSource.disconnect();}catch{}state.guideSource=null;}if(state.guideGain){try{state.guideGain.disconnect();}catch{}state.guideGain=null;}}
function clearGuide(){stopGuide();state.guideFile=null;state.guideRecId=null;if($('guideFile'))$('guideFile').value='';if($('guideOwn'))$('guideOwn').value='';if($('guideStatus'))$('guideStatus').textContent='Keine Gesangshilfe ausgewählt.';}
async function prepareGuide(){
  const file=state.guideFile,recId=state.guideRecId;if(!file&&!recId)return null;
  const Context=window.AudioContext||window.webkitAudioContext;if(!Context)throw Error('Dieser Browser unterstützt keine zusätzliche Gesangshilfe.');
  const ctx=state.audioContext||(state.audioContext=new Context());await ctx.resume();
  let bytes,offset=0;
  if(file){bytes=await file.arrayBuffer();}
  else{
    let r=guideChoice(recId,state.songId);
    if(!r)throw Error('Gesangshilfe nicht gefunden.');
    if(recId.startsWith('shared:')){
      r=throwIfError(await sb.from('recording_guides').select('recording_id,song_id,audio_path,label,reference_lead_ms').eq('recording_id',r.recording_id).eq('song_id',state.songId).maybeSingle());
      if(!r)throw Error('Diese Gesangshilfe wurde nicht mehr freigegeben. Bitte neu laden.');
    }
    const {data,error}=await sb.storage.from('recordings').download(r.audio_path);if(error)throw error;bytes=await data.arrayBuffer();offset=Math.max(0,Number(r.reference_lead_ms||0)/1000);
  }
  const buffer=await ctx.decodeAudioData(bytes);if(offset>=buffer.duration)throw Error('Gesangshilfe ist zu kurz.');return {ctx,buffer,offset};
}
function playGuide(guide,onended,when){if(!guide)return;const {ctx,buffer,offset}=guide;const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=Number($('guideVolume')?.value??60)/100;source.connect(gain).connect(ctx.destination);source.onended=onended||null;state.guideSource=source;state.guideGain=gain;source.start(when??ctx.currentTime,offset);}
async function previewGuide(){
  if(state.countdownActive||state.recordFinishing||state.recorder?.state==='recording')return;
  stopGuide();const owner=state.user?.id,songId=state.songId,choice=state.guideRecId,file=state.guideFile;
  if(!choice&&!file)throw Error('Bitte zuerst eine Gesangshilfe auswählen.');
  const token=state.guidePreviewToken=Symbol();const guide=await prepareGuide();
  if(state.guidePreviewToken!==token||state.user?.id!==owner||state.page!=='record'||state.songId!==songId||state.guideRecId!==choice||state.guideFile!==file||state.countdownActive||state.recorder?.state==='recording')return;
  $('recMedia')?.querySelector('audio,video')?.pause();
  playGuide(guide,()=>{if($('guideStatus'))$('guideStatus').textContent='Gesangshilfe beendet.';});
  if($('guideStatus'))$('guideStatus').textContent='Gesangshilfe wird abgespielt …';
}
function stopRecordingBacking(){
  const source=state.recordBackingSource,gain=state.recordBackingGain;
  state.recordBackingSource=null;state.recordBackingGain=null;
  if(source){try{source.onended=null;source.stop();source.disconnect();}catch{}}
  if(gain){try{gain.disconnect();}catch{}}
}
async function prepareRecordingBacking(media,ctx){
  if(!media||media.tagName!=='AUDIO'||!ctx)return null;
  const url=media.src;if(state.recordBufferCache?.url===url)return {ctx,buffer:state.recordBufferCache.buffer};
  try{
    const response=await fetch(url);if(!response.ok)throw Error('Playback nicht lesbar.');
    const buffer=await ctx.decodeAudioData(await response.arrayBuffer());
    if(buffer.duration<=0)throw Error('Playback ist leer.');
    if(state.recordMediaBlobUrl===url)state.recordBufferCache={url,buffer};
    return {ctx,buffer};
  }catch(e){console.warn('Playback wird über den vollständig geladenen Mediaplayer wiedergegeben.',errText(e));return null;}
}
function scheduledLeadMs(ctx,when,recordStart){
  const now=performance.now();let outputTime=now+(when-ctx.currentTime)*1000;
  try{const stamp=ctx.getOutputTimestamp?.();if(stamp&&stamp.performanceTime>0&&Number.isFinite(stamp.contextTime)){
    const candidate=stamp.performanceTime+(when-stamp.contextTime)*1000;
    if(candidate>=now-100&&candidate<=now+2000)outputTime=candidate;
  }}catch{}
  return Math.min(120000,Math.max(0,Math.round(outputTime-recordStart)));
}
function startScheduledBacking(backing,when,onended){
  const {ctx,buffer}=backing,source=ctx.createBufferSource(),gain=ctx.createGain();
  source.buffer=buffer;gain.gain.value=Number($('backingVolume')?.value??80)/100;source.connect(gain).connect(ctx.destination);source.onended=onended;
  state.recordBackingSource=source;state.recordBackingGain=gain;source.start(when);
}
function lockRecordingInputs(locked){for(const id of ['guideFile','guideOwn','voiceLabel','customBackgroundFile','cameraEnabled','micSelect']){const el=$(id);if(el)el.disabled=locked;}}

function setupMediaDrop(){const zone=$('uploadZone'),input=$('mediaFile');if(!zone||!input)return;
  for(let ev of ['dragenter','dragover'])zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.add('dragging');});
  for(let ev of ['dragleave','drop'])zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.remove('dragging');});
  zone.addEventListener('drop',e=>{const f=e.dataTransfer.files[0];if(f){state.trackFile=f;$('mediaSelection').textContent=f.name+' ('+(f.size/1048576).toFixed(1)+' MB)';}});
  input.addEventListener('change',()=>{state.trackFile=input.files[0]||null;$('mediaSelection').textContent=state.trackFile?state.trackFile.name:'Keine Datei ausgewählt';});
}

async function compressLargeVideo(original){
  const outMime=['video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/webm'].find(t=>window.MediaRecorder?.isTypeSupported(t));
  if(!outMime||!HTMLCanvasElement.prototype.captureStream||!(window.AudioContext||window.webkitAudioContext))
    throw Error('Automatische Videokomprimierung wird hier nicht unterstützt. Bitte Chrome oder Edge am Computer verwenden.');
  const video=document.createElement('video'), url=URL.createObjectURL(original);
  video.src=url;video.preload='auto';video.playsInline=true;
  video.style.cssText='position:fixed;left:-10000px;top:0;width:2px;height:2px;pointer-events:none';
  document.body.appendChild(video);
  let audio=null,stream=null,recorder=null,interval=null,frame=null;
  try{
    await new Promise((ok,fail)=>{
      if(video.readyState>=1)return ok();
      video.addEventListener('loadedmetadata',ok,{once:true});
      video.addEventListener('error',()=>fail(Error('Videodatei konnte nicht gelesen werden.')),{once:true});
      video.load();
    });
    const duration=video.duration;
    if(!Number.isFinite(duration)||duration<=0||duration>1200)throw Error('Das Video muss zwischen 1 Sekunde und 20 Minuten lang sein.');
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,960/Math.max(1,video.videoWidth),540/Math.max(1,video.videoHeight));
    canvas.width=Math.max(2,Math.round(video.videoWidth*scale/2)*2);
    canvas.height=Math.max(2,Math.round(video.videoHeight*scale/2)*2);
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('Videokomprimierung nicht verfügbar.');
    const draw=()=>{if(video.readyState>=2)ctx.drawImage(video,0,0,canvas.width,canvas.height);frame=requestAnimationFrame(draw);};
    draw();
    stream=canvas.captureStream(20);
    audio=new (window.AudioContext||window.webkitAudioContext)();
    const source=audio.createMediaElementSource(video),dest=audio.createMediaStreamDestination();
    source.connect(dest);
    dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
    await audio.resume();
    const videoRate=Math.max(160000,Math.min(1100000,Math.floor(40*1024*1024*8/duration)-96000));
    recorder=new MediaRecorder(stream,{mimeType:outMime,videoBitsPerSecond:videoRate,audioBitsPerSecond:96000});
    const chunks=[];
    const finished=new Promise((ok,fail)=>{
      recorder.ondataavailable=e=>{if(e.data?.size){chunks.push(e.data);recordedBytes+=e.data.size;if(recordedBytes>maxUpload-2*1024*1024&&recorder.state==='recording'&&current()){notify('Die Dateigröße nähert sich 48 MB. Die Aufnahme wird sicher beendet.');finishRecord();}}};
      recorder.onerror=e=>fail(Error('Komprimierung fehlgeschlagen.'));
      recorder.onstop=()=>{const b=new Blob(chunks,{type:'video/webm'});b.size?ok(new File([b],original.name.replace(/\.[^.]+$/,'')+'-klein.webm',{type:'video/webm'})):fail(Error('Das Video konnte nicht verarbeitet werden.'));};
    });
    video.addEventListener('ended',()=>{if(recorder.state!=='inactive')recorder.stop();},{once:true});
    recorder.start(1000);
    try{await video.play();}catch{throw Error('Videowiedergabe blockiert. Bitte Chrome oder Edge am Computer verwenden.');}
    interval=setInterval(()=>notify('Video wird verkleinert: '+Math.min(99,Math.round(video.currentTime/duration*100))+' %. Bitte Tab offen lassen.'),1000);
    const result=await finished;
    if(result.size>maxUpload)throw Error('Das verkleinerte Video ist weiterhin größer als 48 MB.');
    return result;
  }finally{
    if(interval)clearInterval(interval);
    if(frame)cancelAnimationFrame(frame);
    video.pause();
    if(recorder&&recorder.state!=='inactive')try{recorder.stop();}catch{}
    if(stream)stream.getTracks().forEach(t=>t.stop());
    if(audio)await audio.close().catch(()=>{});
    video.removeAttribute('src');video.load();video.remove();URL.revokeObjectURL(url);
  }
}

async function removeSongMedia(){
  if(!isTeacher())throw Error('Nur Lehrkräfte können Begleitdateien entfernen.');
  const song=findSong();if(!song?.accompaniment_path)throw Error('Keine Begleitdatei vorhanden.');
  if(!await confirmStudentState('Datei entfernen?','Die hochgeladene MP3-, MP4- oder andere Begleitdatei wird aus diesem Lied entfernt. Das Lied, seine Zuweisungen und die Gesangsaufnahmen bleiben bestehen.',song.title))return;
  const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'remove_song_media',songId:song.id,confirmPath:song.accompaniment_path}});
  const result=await adminFunctionResult({data,error});
  state.trackFile=null;state.mediaUrl=null;state.mediaPath=null;state.mediaSongId=null;
  await refresh();
  notify(result.warning?'Datei aus dem Lied entfernt. '+result.warning:'Begleitdatei entfernt. Du kannst eine neue hochladen.',!!result.warning);
}
async function uploadMedia(){let file=state.trackFile;const song=findSong();if(!song||!file)throw Error('Bitte zuerst eine Audio- oder Videodatei auswählen.');let mime=file.type.split(';')[0];if(!allowedMimes.has(mime))throw Error('Nicht unterstützter Dateityp: '+(mime||'unbekannt'));if(file.size>maxUpload){if(!mime.startsWith('video/'))throw Error('Audiodateien müssen kleiner als 48 MB sein.');notify('Großes Video wird automatisch verkleinert. Dies dauert etwa so lange wie das Video.');file=await compressLargeVideo(file);mime=file.type;}let ext=(file.name.split('.').pop()||'').toLowerCase();if(!/^(mp3|wav|m4a|mp4|ogg|webm)$/.test(ext))throw Error('Dateiendung nicht unterstützt.');let path=`${song.id}/${crypto.randomUUID()}.${ext}`;notify('Begleitung wird hochgeladen …');throwIfError(await sb.storage.from('accompaniments').upload(path,file,{contentType:mime,upsert:false}));let result=await sb.from('songs').update({accompaniment_path:path,accompaniment_mime:mime}).eq('id',song.id);if(result.error)throw result.error;state.trackFile=null;await refresh();notify('Begleitung für zugewiesene Schüler bereitgestellt.');}
async function refreshMics(ask=true){const select=$('micSelect');if(!select||!navigator.mediaDevices?.enumerateDevices)return;
  let temp=null;if(ask){temp=await navigator.mediaDevices.getUserMedia({audio:true});}
  try{const devices=(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==='audioinput');select.innerHTML='<option value="">Standardmikrofon</option>'+devices.map((d,i)=>`<option value="${esc(d.deviceId)}" ${d.deviceId===state.deviceId?'selected':''}>${esc(d.label||'Mikrofon '+(i+1))}</option>`).join('');}finally{temp?.getTracks().forEach(t=>t.stop());}}
function stopRecorder(){state.recordAttempt=null;const cleanup=state.recordCleanup;state.recordCleanup=null;cleanup?.();stopRecordingBacking();stopGuide();const media=$('recMedia')?.querySelector('audio,video');if(media)media.pause();festiveStop();state.countdownActive=false;state.recordFinishing=false;lockRecordingInputs(false);if(state.recorder){state.recorder.onstop=null;state.recorder.ondataavailable=null;if(state.recorder.state==='recording'){try{state.recorder.stop()}catch{}}}state.recorder=null;state.videoRecorder=null;state.videoStream?.getTracks().forEach(t=>t.stop());state.videoStream=null;state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;state.pcmCapture?.close();state.pcmCapture=null;if(state.timer)clearInterval(state.timer);state.timer=null;}
function clearPending(){if(state.pending?.url)URL.revokeObjectURL(state.pending.url);if(state.pending?.videoUrl)URL.revokeObjectURL(state.pending.videoUrl);state.pending=null;}
function recordingUi(live){const s=$('micStage'),go=$('startRecording'),stop=$('stopRecording');if(!s)return;s.classList.toggle('recording-live',live);if(go)go.classList.toggle('hidden',live);if(stop)stop.classList.toggle('hidden',!live);}
function setRecordingStatus(message){if($('recLive'))$('recLive').innerHTML=message;}
// Schreibt die parallel aufgezeichnete Mikrofonspur als WAV für das bestehende Tonstudio.
function audioPcmToWav(chunks,sampleRate){
  const frames=chunks.reduce((n,a)=>n+a.length,0);
  if(!frames)throw Error('Keine Audiospur aufgenommen. Bitte erneut versuchen.');
  const bytes=44+frames*2,buffer=new ArrayBuffer(bytes),view=new DataView(buffer);
  const word=(p,s)=>{for(let j=0;j<s.length;j++)view.setUint8(p+j,s.charCodeAt(j));};
  word(0,'RIFF');view.setUint32(4,bytes-8,true);word(8,'WAVE');word(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);word(36,'data');
  view.setUint32(40,frames*2,true);
  let p=44;
  for(const chunk of chunks)for(let i=0;i<chunk.length;i++){
    const s=Math.max(-1,Math.min(1,chunk[i]));
    view.setInt16(p,s<0?s*32768:s*32767,true);p+=2;
  }
  return new Blob([buffer],{type:'audio/wav'});
}
function startPcmCapture(stream){
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextClass)throw Error('Dein Browser kann die Gesangsspur nicht getrennt speichern.');
  const ctx=new AudioContextClass();
  const source=ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  const processor=ctx.createScriptProcessor(2048,1,1),chunks=[];
  let recording=false;
  processor.onaudioprocess=e=>{
    if(recording)chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    e.outputBuffer.getChannelData(0).fill(0);
  };
  source.connect(processor);processor.connect(ctx.destination);
  return {chunks,sampleRate:ctx.sampleRate,context:ctx,
    begin(){recording=true;},end(){recording=false;},
    close(){processor.onaudioprocess=null;try{processor.disconnect();source.disconnect();}catch{}ctx.close().catch(()=>{});}};
}

// Die sechs hochgeladenen Bilder; Verarbeitung und Kamerabild bleiben im Browser.
const festiveNames=['Ohne Hintergrund','Weihnachtswald','Goldene Herzen','Goldener Sternenglanz','Weihnachtsdorf','Weihnachtsbaum','Festlicher Sternenrahmen'];
const festiveFiles=[null,...[16,17,18,19,20,21].map(n=>`assets/backgrounds/christmas-${n}.jpg`)];
let festiveSession=null, festiveChoice=0, festiveModel=null, festiveGeneration=0;
let festiveWork=Promise.resolve(), festivePending=null;
const festiveImages=new Map();
const customBackgroundIndex=7;
function clearCustomBackground(){if(festiveFiles[customBackgroundIndex])URL.revokeObjectURL(festiveFiles[customBackgroundIndex]);festiveFiles.length=customBackgroundIndex;festiveNames.length=customBackgroundIndex;festiveImages.delete(customBackgroundIndex);if(festiveChoice===customBackgroundIndex)festiveChoice=0;}
async function setCustomBackground(file){if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error('Bitte JPG, PNG oder WEBP bis 12 MB auswählen.');const owner=state.user?.id,url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();if(state.user?.id!==owner||state.page!=='record'||state.countdownActive||state.recordFinishing||state.recorder?.state==='recording')return;clearCustomBackground();festiveNames[customBackgroundIndex]='Mein Hintergrund';festiveFiles[customBackgroundIndex]=url;festiveImages.set(customBackgroundIndex,Promise.resolve(img));festiveChoice=customBackgroundIndex;festiveButtons();if($('customBackgroundStatus'))$('customBackgroundStatus').textContent='Eigenes Bild ausgewählt: '+file.name+'. Klicke auf „Kamera testen“.';if(festiveSession||festivePending)await festivePreview();}finally{if(festiveFiles[customBackgroundIndex]!==url)URL.revokeObjectURL(url);}}
function festiveStatus(text){const el=$('festiveStatus');if(el)el.textContent=text;}
function festiveArt(n){
  if(!festiveImages.has(n))festiveImages.set(n,new Promise((resolve,reject)=>{
    const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>{festiveImages.delete(n);reject(Error('Das Weihnachtsbild konnte nicht geladen werden. Bitte erneut versuchen.'));};img.src=festiveFiles[n];
  }));
  return festiveImages.get(n);
}
function festiveCover(ctx,img,width,height){
  const iw=img.naturalWidth||img.videoWidth||img.width,ih=img.naturalHeight||img.videoHeight||img.height;
  const scale=Math.max(width/iw,height/ih),w=iw*scale,h=ih*scale;
  ctx.drawImage(img,(width-w)/2,(height-h)/2,w,h);
}
function festivePicker(){return '<div class="row" style="margin:10px 0"><button type="button" class="button-secondary" data-action="camera-test">Kamera testen</button><button type="button" class="button-secondary" data-action="camera-off">Kamera ausschalten</button></div><p id="festiveStatus" class="muted" role="status" aria-live="polite">Wähle deinen Hintergrund und klicke auf „Kamera testen“.</p><div id="festiveChoices" class="festive-choices" role="group" aria-label="Virtueller Hintergrund"></div><div class="panel" style="margin-top:12px"><h4>Eigener Hintergrund</h4><button type="button" class="button-secondary" data-action="choose-background">+ Eigenen Hintergrund hochladen</button><input id="customBackgroundFile" type="file" accept="image/jpeg,image/png,image/webp" hidden><p id="customBackgroundStatus" class="tiny muted">'+(festiveFiles[customBackgroundIndex]?'Eigenes Bild ausgewählt.':'JPG, PNG oder WEBP bis 12 MB.')+' Klicke anschließend auf „Kamera testen“.</p><p class="tiny muted">Das Bild selbst bleibt in dieser Sitzung auf deinem Gerät; es ist nur im abgegebenen Kameravideo sichtbar.</p></div>';}
function festiveButtons(){
  const el=$('festiveChoices');if(!el)return;el.replaceChildren();
  festiveNames.forEach((name,n)=>{
    const b=document.createElement('button');b.type='button';b.className='button-secondary festive-choice';b.setAttribute('aria-pressed',String(n===festiveChoice));b.disabled=state.countdownActive||state.recorder?.state==='recording';
    if(n){const img=document.createElement('img');img.src=festiveFiles[n];img.alt='';img.loading='lazy';b.append(img);}
    b.append(document.createTextNode(name));
    b.onclick=async()=>{
      if(state.countdownActive||state.recorder?.state==='recording')return;
      festiveChoice=n;festiveButtons();
      if(festiveSession||festivePending){try{await festivePreview();}catch(e){notify(errText(e),true);}}
    };el.append(b);
  });
}
function festiveStop(){
  festiveGeneration++;festivePending=null;
  const s=festiveSession;festiveSession=null;
  if(s){s.dead=true;cancelAnimationFrame(s.frame);s.raw.getTracks().forEach(t=>t.stop());s.output?.getTracks().forEach(t=>t.stop());s.video.srcObject=null;}
  const p=$('cameraPreview');if(p){p.srcObject=null;p.style.display='none';}
  festiveStatus('Kamera ausgeschaltet.');
}
async function festiveLoad(){
  if(!festiveModel)festiveModel=(async()=>{
    const probe=document.createElement('canvas');const gl=probe.getContext('webgl2')||probe.getContext('webgl');
    if(!gl)throw Error('Für virtuelle Hintergründe bitte die Grafikbeschleunigung im Browser aktivieren.');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if(!window.SelfieSegmentation)await new Promise((ok,fail)=>{
      const script=document.createElement('script');let timer;
      const failed=()=>{clearTimeout(timer);script.remove();fail(Error('Hintergrund-Erkennung konnte nicht geladen werden.'));};
      script.src='https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/selfie_segmentation.js';
      script.onload=()=>{clearTimeout(timer);ok();};script.onerror=failed;timer=setTimeout(failed,20000);document.head.append(script);
    });
    const model=new window.SelfieSegmentation({locateFile:f=>'https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/'+f});
    model.setOptions({modelSelection:1});await model.initialize();return model;
  })().catch(e=>{festiveModel=null;throw e;});
  return festiveModel;
}
// Ein Modell verarbeitet immer nur ein Bild, auch bei schnellem Hintergrundwechsel.
function festiveSend(model,s,paint){
  const work=festiveWork.catch(()=>{}).then(async()=>{if(s.dead)return;model.onResults(r=>{if(!s.dead)paint(r);});await model.send({image:s.video});});
  festiveWork=work;return work;
}
function festivePreview(){
  festiveStop();const generation=festiveGeneration,choice=festiveChoice;
  const pending=festiveStart(generation,choice);festivePending=pending;
  pending.finally(()=>{if(festivePending===pending)festivePending=null;}).catch(()=>{});
  return pending;
}
async function festiveStart(generation,choice){
  const p=$('cameraPreview');if(!p)throw Error('Bitte zuerst „Einsingen“ öffnen.');
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Bitte die Webseite über HTTPS öffnen und den Kamerazugriff im Browser erlauben.');
  festiveStatus('Kamerazugriff wird angefragt …');let s;
  try{
    const raw=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:24}},audio:false});
    if(generation!==festiveGeneration||!p.isConnected){raw.getTracks().forEach(t=>t.stop());throw Error('Kameravorschau beendet.');}
    const video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=raw;
    s={raw,video,dead:false,output:raw};festiveSession=s;
    p.srcObject=raw;p.style.display='block';await Promise.all([video.play(),p.play()]);
    if(s.dead)throw Error('Kameravorschau beendet.');
    $('cameraEnabled').checked=true;
    festiveStatus(choice?'Kamera läuft. Hintergrund und Personenerkennung werden geladen …':'Kamera läuft ohne virtuellen Hintergrund.');
    if(choice){
      try{
        const [model,bg]=await Promise.all([festiveLoad(),festiveArt(choice)]);
        if(s.dead)throw Error('Kameravorschau beendet.');
        const canvas=document.createElement('canvas');canvas.width=video.videoWidth||640;canvas.height=video.videoHeight||480;
        const x=canvas.getContext('2d');if(!x||!canvas.captureStream)throw Error('Virtuelle Hintergründe werden in diesem Browser nicht unterstützt.');
        const paint=r=>{
          x.save();x.clearRect(0,0,canvas.width,canvas.height);
          x.drawImage(r.segmentationMask,0,0,canvas.width,canvas.height);
          x.globalCompositeOperation='source-in';x.drawImage(r.image,0,0,canvas.width,canvas.height);
          x.globalCompositeOperation='destination-over';festiveCover(x,bg,canvas.width,canvas.height);x.restore();
        };
        await festiveSend(model,s,paint);if(s.dead)throw Error('Kameravorschau beendet.');
        s.output=canvas.captureStream(24);p.srcObject=s.output;await p.play();
        festiveStatus('Kamera läuft mit „'+festiveNames[choice]+'“.');
        const tick=async()=>{
          if(s.dead)return;
          try{await festiveSend(model,s,paint);if(!s.dead)s.frame=requestAnimationFrame(tick);}
          catch(e){if(s.dead)return;if(state.recorder?.state==='recording'){finishRecord();festiveStop();notify('Hintergrund-Erkennung unterbrochen. Die Aufnahme wurde beendet.',true);}else{const output=s.output;s.output=s.raw;output.getTracks().forEach(t=>t.stop());p.srcObject=s.raw;p.play().catch(()=>{});festiveStatus('Personenerkennung unterbrochen. Kamera läuft ohne Hintergrund. Bitte erneut testen.');}}
        };s.frame=requestAnimationFrame(tick);
      }catch(e){
        if(s.dead)throw e;
        // Bei Ladefehlern bleibt die echte Vorschau sichtbar; keine leere Kamera.
        if(s.output!==s.raw){s.output.getTracks().forEach(t=>t.stop());s.output=s.raw;p.srcObject=s.raw;await p.play();}
        festiveChoice=0;festiveButtons();festiveStatus(errText(e)+' Kamera läuft ohne Hintergrund.');
      }
    }
    if(s.dead)throw Error('Kameravorschau beendet.');return s.output;
  }catch(e){
    if(generation===festiveGeneration){festiveStop();if($('cameraEnabled'))$('cameraEnabled').checked=false;
      const message=e.name==='NotAllowedError'?'Kamerazugriff wurde blockiert. Bitte in den Browser-Einstellungen für diese Seite erlauben und erneut testen.':e.name==='NotFoundError'?'Keine Kamera gefunden. Bitte eine Kamera anschließen.':e.name==='NotReadableError'?'Die Kamera ist gerade belegt. Bitte andere Kamera-Apps schließen.':errText(e);
      festiveStatus(message);throw Error(message);
    }throw e;
  }
}

async function startRecord(){
  if(state.recorder?.state==='recording'||state.countdownActive||state.recordFinishing||state.pending?.submitting)return;
  const song=findSong();
  if(!song||!canRecord(song))throw Error('Dieses Lied ist nicht zum Einsingen freigegeben.');
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('Dein Browser unterstützt hier keine Aufnahme.');
  stopGuide();clearPending();
  const area=$('reviewArea');if(area)area.innerHTML='';
  const start=$('startRecording');if(start)start.disabled=true;
  const owner=state.user.id,attempt=state.recordAttempt=Symbol();let cleanupPlayback=()=>{};let recordingFailed=false;
  const current=()=>state.recordAttempt===attempt&&state.user?.id===owner&&state.songId===song.id&&state.page==='record';
  const ensureCurrent=()=>{if(!current())throw Error('Aufnahme abgebrochen.');};
  try{
    const id=$('micSelect')?.value||state.deviceId;
    state.deviceId=id;state.countdownActive=true;lockRecordingInputs(true);
    const voiceLabel=$('voiceLabel')?.value||null;
    setRecordingStatus('Begleitung und Gesangshilfe werden vorbereitet …');
    const guidePromise=prepareGuide();guidePromise.catch(()=>{});
    let playbackCtx=null;
    if(song.accompaniment_path&&!mediaIsVideo(song.accompaniment_path,song.accompaniment_mime)){
      const Context=window.AudioContext||window.webkitAudioContext;
      if(Context){playbackCtx=state.audioContext||(state.audioContext=new Context());try{await playbackCtx.resume();}catch{playbackCtx=null;}}
    }
    await state.recordPreload;const guide=await guidePromise;ensureCurrent();
    const media=$('recMedia')?.querySelector('audio,video');
    if(song.accompaniment_path&&!media)throw Error('Begleitung noch nicht verfügbar. Bitte Seite neu laden.');
    if(media){media.pause();media.currentTime=0;await waitMediaReady(media);}
    const backing=await prepareRecordingBacking(media,playbackCtx);ensureCurrent();
    const camera=!!$('cameraEnabled')?.checked;
    const audio=id?{deviceId:{ideal:id},echoCancellation:false,noiseSuppression:false,autoGainControl:false}:{echoCancellation:false,noiseSuppression:false,autoGainControl:false};
    // Nur EIN MediaRecorder: Bild und Stimme sind damit in exakt demselben Video.
    if(camera){
      const output=await (festivePending||Promise.resolve(festiveSession?.output||null));ensureCurrent();
      const cameraOutput=output||await festivePreview();ensureCurrent();
      const mic=await navigator.mediaDevices.getUserMedia({audio,video:false});
      if(!current()){mic.getTracks().forEach(t=>t.stop());throw Error('Aufnahme abgebrochen.');}
      state.stream=new MediaStream([...mic.getAudioTracks(),...cameraOutput.getVideoTracks()]);
    }else{
      festiveStop();const mic=await navigator.mediaDevices.getUserMedia({audio,video:false});
      if(!current()){mic.getTracks().forEach(t=>t.stop());throw Error('Aufnahme abgebrochen.');}state.stream=mic;
    }
    if(camera){
      const preview=$('cameraPreview');if(preview){preview.srcObject=state.stream;preview.style.display='block';preview.play().catch(()=>{});}
      state.pcmCapture=startPcmCapture(state.stream);
      await state.pcmCapture.context.resume();ensureCurrent();
    }
    const supported=camera?
      ['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t)):
      ['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(t=>MediaRecorder.isTypeSupported(t));
    const recorder=new MediaRecorder(state.stream,{...(supported?{mimeType:supported}:{}),...(camera?{videoBitsPerSecond:750000,audioBitsPerSecond:96000}:{audioBitsPerSecond:128000})});
    const chunks=[];let referenceLead=0,recordedBytes=0;
    let autoStopTimer=null,accompaniment=null,accompanimentEnded=null;
    const clearAutoStop=()=>{if(autoStopTimer!==null){clearTimeout(autoStopTimer);autoStopTimer=null;}if(accompaniment&&accompanimentEnded)accompaniment.removeEventListener('ended',accompanimentEnded);accompanimentEnded=null;accompaniment=null;};cleanupPlayback=()=>{clearAutoStop();stopRecordingBacking();stopGuide();if(media){media.pause();media.controls=true;}};state.recordCleanup=cleanupPlayback;
    state.recorder=recorder;
    recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
    recorder.onstop=()=>{
      if(!current()||state.recorder!==recorder)return;
      cleanupPlayback();
      state.recordCleanup=null;state.recordAttempt=null;
      const recorded=new Blob(chunks,{type:recorder.mimeType||(camera?'video/webm':'audio/webm')});
      const capture=state.pcmCapture;capture?.end();state.pcmCapture=null;
      const audioChunks=capture?.chunks||[],sampleRate=capture?.sampleRate||48000;
      capture?.close();
      state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;
      festiveStop();const preview=$('cameraPreview');if(preview){preview.srcObject=null;preview.style.display='none';}
      if(state.timer)clearInterval(state.timer);state.timer=null;state.recordFinishing=false;recordingUi(false);lockRecordingInputs(false);
      try{
        if(recordingFailed)throw Error('Wiedergabe konnte nicht starten. Bitte erneut aufnehmen.');
        if(!recorded.size)throw Error('Aufnahme war leer. Bitte erneut versuchen.');
        const audioBlob=camera?audioPcmToWav(audioChunks,sampleRate):recorded;
        const url=URL.createObjectURL(audioBlob);
        state.pending={id:crypto.randomUUID(),ownerId:owner,songId:song.id,blob:audioBlob,url,remotePath:null,referenceLeadMs:referenceLead,trackLabel:voiceLabel};
        if(camera){
          state.pending.videoBlob=recorded;state.pending.videoUrl=URL.createObjectURL(recorded);
          state.pending.videoMime=recorded.type;
        }
        setRecordingStatus('Aufnahme beendet. Bitte Ton und Video kontrollieren.');renderReview();
      }catch(e){setRecordingStatus(errText(e));notify(errText(e),true);}
    };
    recorder.onerror=e=>notify('Aufnahmefehler: '+errText(e.error||e),true);
    for(let n=3;n>0;n--){
      setRecordingStatus(`<b>Aufnahme startet in ${n} …</b>`);
      await new Promise(r=>setTimeout(r,950));
    }
    if(!current()||state.recorder!==recorder)return;
    state.countdownActive=false;
    recorder.start(300);
    state.pcmCapture?.begin();
    const localStart=performance.now();state.started=Date.now();
    setRecordingStatus('<strong><span class="mic-dot"></span>AUFNAHME LÄUFT</strong>');recordingUi(true);
    const endReference=()=>{
      if(state.recorder!==recorder||recorder.state!=='recording'||autoStopTimer!==null)return;
      setRecordingStatus('<strong>Begleitung beendet – noch 5 Sekunden für den letzten Ton …</strong>');
      autoStopTimer=setTimeout(()=>{autoStopTimer=null;if(state.recorder===recorder&&recorder.state==='recording')finishRecord();},5000);
    };
    if($('recTimer'))$('recTimer').textContent='00:00';
    state.timer=setInterval(()=>{
      const elapsed=(Date.now()-state.started)/1000;if($('recTimer'))$('recTimer').textContent=humanDuration(elapsed);
      if(camera&&state.pcmCapture?.sampleRate&&elapsed>(maxUpload-2*1024*1024)/(2*state.pcmCapture.sampleRate)){notify('Die Tonspur nähert sich der Dateigrenze. Aufnahme wird beendet.');finishRecord();}
      if(!backing&&media?.ended)endReference();
    },250);
    if(media)media.controls=false;
    if(backing){
      const when=backing.ctx.currentTime+.12;
      referenceLead=scheduledLeadMs(backing.ctx,when,localStart);
      startScheduledBacking(backing,when,endReference);playGuide(guide,null,when);
    }else if(media){
      accompaniment=media;accompanimentEnded=endReference;media.addEventListener('ended',accompanimentEnded);
      let began=false;
      const startTogether=()=>{if(began||state.recorder!==recorder||recorder.state!=='recording')return;began=true;referenceLead=Math.min(120000,Math.max(0,Math.round(performance.now()-localStart-(Number(media.currentTime)||0)*1000)));try{playGuide(guide);}catch(e){recordingFailed=true;notify(errText(e),true);finishRecord();}};
      media.addEventListener('playing',startTogether,{once:true});
      try{await media.play();startTogether();}catch(e){recordingFailed=true;cleanupPlayback();if(recorder.state==='recording')finishRecord();notify('Begleitung konnte nicht gestartet werden. Bitte erneut aufnehmen.',true);}
      finally{media.removeEventListener('playing',startTogether);}
    }else if(guide){const when=guide.ctx.currentTime+.12;referenceLead=scheduledLeadMs(guide.ctx,when,localStart);playGuide(guide,endReference,when);}

  }catch(e){if(current()){cleanupPlayback();stopRecorder();recordingUi(false);setRecordingStatus('Aufnahme konnte nicht starten.');throw e;}return;}
  finally{if(start)start.disabled=false;}
}
function finishRecord(){
  if(state.recorder?.state==='recording'){
    state.recordFinishing=true;state.recorder.stop();state.recordCleanup?.();
    setRecordingStatus('Aufnahme wird vorbereitet …');
  }
}
function renderReview(){const p=state.pending,area=$('reviewArea');if(!area||!p||p.songId!==state.songId)return;
  area.innerHTML=`<div class="success-box"><h3>Aufnahme anhören</h3><p>Erst anhören. Wenn du zufrieden bist, gib sie an Frau Nolte ab.</p><p><b>Abgabe als ${esc(state.profile.display_name||state.profile.username)}</b> (${esc(state.user.email||'')})${p.trackLabel?' · '+esc(p.trackLabel):''}</p><audio controls class="media" src="${esc(p.url)}"></audio>${p.videoUrl?`<h4>Dein Kameravideo</h4><video controls playsinline class="media" src="${esc(p.videoUrl)}"></video><p class="tiny muted">Kameravideo mit deinem Gesang. Bei der Abgabe wird es zusammen mit deiner separaten Tonspur geschützt an Frau Nolte übertragen.</p><a class="button-secondary" href="${esc(p.videoUrl)}" download="schulchor-kamera.${p.videoMime?.includes("mp4")?"mp4":"webm"}">Video auf diesem PC speichern</a>`:""}<div class="row"><button class="button" data-action="submit-record" ${p.submitting?'disabled':''}>✓ An Frau Nolte abgeben</button><button class="button-secondary" data-action="discard-record">Neu aufnehmen</button></div><p id="submitStatus" class="tiny">Noch nicht abgegeben.</p></div>`;}
function audioFormat(file){
  let mime=String(file.type||'').split(';')[0].toLowerCase();
  const suffix=String(file.name||'').split('.').pop().toLowerCase();
  const byExt={mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',mp4:'audio/mp4',ogg:'audio/ogg',webm:'audio/webm'};
  if(!mime||mime==='application/octet-stream')mime=byExt[suffix]||'';
  if(mime==='audio/x-m4a'||mime==='audio/m4a')mime='audio/mp4';
  if(mime==='audio/mp3')mime='audio/mpeg';
  const exts={'audio/mp4':'m4a','audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/ogg':'ogg','audio/webm':'webm'};
  if(!exts[mime])throw Error('Bitte MP3, WAV, M4A, OGG oder WEBM verwenden.');
  return {mime,ext:exts[mime]};
}
async function verifiedOwner(expected){
  const {data,error}=await sb.auth.getUser();if(error)throw error;
  if(!data?.user||data.user.id!==expected||state.user?.id!==expected||state.profile?.id!==expected)throw Error('Das angemeldete Konto hat gewechselt. Bitte neu anmelden.');
  return expected;
}
async function submitRecord(){
  const p=state.pending;if(!p||p.songId!==state.songId||p.ownerId!==state.user?.id)throw Error('Keine Aufnahme dieses Kontos zum Abgeben vorhanden.');
  if(p.submitting)return;
  const song=findSong();if(!song||!canRecord(song))throw Error('Das Lied ist nicht mehr zum Einsingen freigegeben.');
  if(p.blob.size>maxUpload||p.videoBlob?.size>maxUpload)throw Error('Eine Datei ist größer als 48 MB. Bitte kürzer aufnehmen. Du kannst dein Video lokal speichern.');
  const {mime,ext}=audioFormat(p.blob);
  const videoMime=p.videoBlob?String(p.videoBlob.type).split(';')[0]:null;
  if(videoMime&&!['video/mp4','video/webm'].includes(videoMime))throw Error('Dieses Videoformat wird nicht unterstützt.');
  p.submitting=true;renderReview();
  try{
    const owner=await verifiedOwner(p.ownerId);const root=owner+'/'+song.id+'/'+p.id;
    notify('Aufnahme wird sicher hochgeladen …');
    if(!p.remotePath){const path=root+'.'+ext;throwIfError(await sb.storage.from('recordings').upload(path,p.blob,{contentType:mime,upsert:false}));p.remotePath=path;}
    if(p.videoBlob&&!p.remoteVideoPath){await verifiedOwner(owner);const path=root+'.camera.'+(videoMime==='video/mp4'?'mp4':'webm');notify('Kameravideo wird sicher hochgeladen …');throwIfError(await sb.storage.from('recordings').upload(path,p.videoBlob,{contentType:videoMime,upsert:false}));p.remoteVideoPath=path;}
    await verifiedOwner(owner);
    const previous=throwIfError(await sb.from('recordings').select('id').eq('id',p.id).maybeSingle());
    if(!previous)throwIfError(await sb.from('recordings').insert({id:p.id,song_id:song.id,student_id:owner,audio_path:p.remotePath,video_path:p.remoteVideoPath||null,track_label:p.trackLabel||null,status:'submitted',reference_lead_ms:p.referenceLeadMs||0}));
    if(state.user?.id!==owner)return;clearPending();state.page='mine';await refresh();notify('Erfolgreich abgegeben! Frau Nolte kann '+(p.videoBlob?'Ton und Video':'die Tonspur')+' jetzt abrufen.');
  }catch(e){if($('submitStatus'))$('submitStatus').textContent='Abgabe nicht abgeschlossen. Bitte erneut versuchen.';throw e;}finally{if(state.pending===p){p.submitting=false;renderReview();}}
}
async function importTrack(){
  if(!isTeacher())throw Error('Nur Lehrkräfte können Tonspuren importieren.');
  const song=state.songs.find(s=>s.id===$('importSong')?.value&&s.status==='active'),file=$('importTrack')?.files?.[0];
  if(!song||!file)throw Error('Bitte aktives Lied und Audiodatei auswählen.');
  if(!file.size||file.size>maxUpload)throw Error('Datei muss zwischen 1 Byte und 48 MB groß sein.');
  const {mime,ext}=audioFormat(file),label='Import: '+(($('importLabel')?.value||'').trim()||file.name).slice(0,90);
  const owner=await verifiedOwner(state.user.id),id=crypto.randomUUID(),path=owner+'/'+song.id+'/'+id+'.'+ext;
  const Context=window.AudioContext||window.webkitAudioContext;if(!Context)throw Error('Audiodatei kann in diesem Browser nicht geprüft werden.');
  const ctx=state.audioContext||(state.audioContext=new Context());await ctx.resume();
  await ctx.decodeAudioData(await file.arrayBuffer());await verifiedOwner(owner);
  notify('Tonspur wird importiert …');throwIfError(await sb.storage.from('recordings').upload(path,file,{contentType:mime,upsert:false}));
  try{await verifiedOwner(owner);throwIfError(await sb.from('recordings').insert({id,song_id:song.id,student_id:owner,audio_path:path,track_label:label,status:'submitted',reference_lead_ms:0}));}
  catch(e){notify('Import nicht abgeschlossen. Bitte technische Betreuung kontaktieren.',true);throw e;}
  state.songId=song.id;await refresh();notify('Tonspur importiert. Sie ist im Tonstudio verfügbar.');
}
async function listenRecord(id){
  const r=state.recs.find(r=>r.id===id);if(!r)throw Error('Aufnahme nicht gefunden.');
  const el=$('audio_'+r.id);if(!el)return;el.innerHTML='<p class="muted tiny">Lade die Aufnahme …</p>';
  const owner=state.user?.id;
  const audio=throwIfError(await sb.storage.from('recordings').createSignedUrl(r.audio_path,900));
  let video=null;if(r.video_path)video=throwIfError(await sb.storage.from('recordings').createSignedUrl(r.video_path,900));
  if(!el.isConnected||state.user?.id!==owner)return;
  el.innerHTML='<audio class="media" controls preload="metadata" src="'+esc(audio.signedUrl)+'"></audio>'+(video?'<video class="media" controls playsinline preload="metadata" src="'+esc(video.signedUrl)+'"></video>':'');
}
async function downloadRecording(id,kind){
  const r=state.recs.find(x=>x.id===id);if(!r)throw Error('Aufnahme nicht gefunden.');
  const path=kind==='video'?r.video_path:r.audio_path;if(!path)throw Error('Diese Datei ist nicht verfügbar.');
  const owner=state.user?.id;const song=state.songs.find(s=>s.id===r.song_id),person=state.people.find(p=>p.id===r.student_id);
  notify('Datei wird heruntergeladen …');const blob=throwIfError(await sb.storage.from('recordings').download(path));
  if(state.user?.id!==owner)throw Error('Konto wurde gewechselt.');
  const extension=blob.type==='audio/wav'?'wav':path.split('.').pop();
  const name=cleanFilename((song?.title||'Schulchor')+'-'+(person?.display_name||state.profile?.display_name||'Stimme')+(r.track_label?'-'+r.track_label:'')+'-'+kind)+'.'+extension;
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000);notify('Download gestartet.');
}

async function deleteIncomingRecording(id){
  if(!isTeacher())throw Error('Nur Lehrkräfte können eingegangene Aufnahmen löschen.');
  const rec=state.recs.find(r=>r.id===id);if(!rec)throw Error('Aufnahme nicht gefunden.');
  const song=state.songs.find(s=>s.id===rec.song_id);
  const singer=state.people.find(p=>p.id===rec.student_id);
  if(!await confirmStudentState('Eingang löschen?','Diese einzelne Gesangsaufnahme wird dauerhaft entfernt. Andere Aufnahmen und das Lied bleiben erhalten.',(song?.title||'Lied')+' – '+(singer?.display_name||singer?.username||'Schüler/in')))return;
  const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'delete_recording_as_teacher',recordingId:id,confirmDelete:true}});
  const result=await adminFunctionResult({data,error});
  await refresh();notify(result.warning?'Eingang gelöscht. '+result.warning:'Eingang gelöscht.',!!result.warning);
}
async function deleteOwnRecording(id){
  const rec=state.recs.find(r=>r.id===id&&r.student_id===state.user?.id);
  if(!rec)throw Error('Du kannst nur deine eigenen Aufnahmen löschen.');
  const song=state.songs.find(s=>s.id===rec.song_id);
  if(!await confirmStudentState('Aufnahme löschen?','Diese Aufnahme wird dauerhaft gelöscht. Das Lied und die anderen Aufnahmen bleiben erhalten.',song?.title||'Meine Aufnahme'))return;
  const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'delete_own_recording',recordingId:id,confirmDelete:true}});
  const result=await adminFunctionResult({data,error});
  await refresh();notify(result.warning?'Aufnahme gelöscht. '+result.warning:'Aufnahme gelöscht.',!!result.warning);
}
async function saveRecStatus(id){const s=document.querySelector(`[data-rec-status="${CSS.escape(id)}"]`);if(!s)return;throwIfError(await sb.from('recordings').update({status:s.value}).eq('id',id));await refresh();notify('Aufnahmestatus geändert.');}
async function createStudent(form){const name=form.elements.name.value.trim(),email=form.elements.email.value.trim();if(!name||!email)throw Error('Name und E-Mail sind erforderlich.');const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'create_student',name,email}});if(error)throw error;if(!data?.ok)throw Error(data?.error||'Konto konnte nicht erstellt werden.');
  await refresh();state.page='people';render();showOneTimeCredentials(data.email,data.password,data.name);notify('Schülerkonto erstellt. Zugangsdaten jetzt sicher weitergeben.');}
function confirmNamedDelete(type,name){
  // Eine einzige, einfache Bestätigung – keine Namen eintippen.
  return new Promise(resolve=>{
    if(document.getElementById('deleteConfirmOverlay')){resolve(false);return;}
    const overlay=document.createElement('div');
    overlay.id='deleteConfirmOverlay';
    overlay.className='delete-confirm-overlay';
    const dialog=document.createElement('section');
    dialog.className='delete-confirm-dialog';
    dialog.setAttribute('role','dialog');
    dialog.setAttribute('aria-modal','true');
    dialog.setAttribute('aria-labelledby','deleteConfirmTitle');
    const heading=document.createElement('h3');
    heading.id='deleteConfirmTitle';
    heading.textContent=type==='song'?'Lied löschen?':'Schülerkonto löschen?';
    const text=document.createElement('p');
    text.textContent=type==='song'
      ? '„'+name+'“ einschließlich seiner Aufnahmen und Begleitdateien dauerhaft löschen? Das kann nicht rückgängig gemacht werden.'
      : 'Schülerkonto „'+name+'“ dauerhaft löschen? Konten mit vorhandenen Aufnahmen können stattdessen deaktiviert werden.';
    const actions=document.createElement('div');
    actions.className='row delete-confirm-actions';
    const cancel=document.createElement('button');
    cancel.type='button';cancel.className='button-secondary';cancel.textContent='Abbrechen';
    const proceed=document.createElement('button');
    proceed.type='button';proceed.className='button-delete-subtle';proceed.textContent='Ja, löschen';
    actions.append(cancel,proceed);
    dialog.append(heading,text,actions);overlay.append(dialog);document.body.append(overlay);
    const finish=answer=>{document.removeEventListener('keydown',onKey);overlay.remove();resolve(answer);};
    const onKey=e=>{if(e.key==='Escape'){e.preventDefault();finish(false);}};
    document.addEventListener('keydown',onKey);
    cancel.addEventListener('click',()=>finish(false));
    proceed.addEventListener('click',()=>finish(true));
    overlay.addEventListener('click',e=>{if(e.target===overlay)finish(false);});
    cancel.focus();
  });
}
async function adminFunctionResult(result){
  if(result.error){
    let reason='';
    try{const payload=await result.error.context?.json();reason=payload?.error||payload?.message||'';}catch{}
    throw Error(reason||errText(result.error));
  }
  if(!result.data?.ok)throw Error(result.data?.error||'Aktion konnte nicht abgeschlossen werden.');
  return result.data;
}
async function toggleStudentActive(id){
  if(!isTeacher())throw Error('Nur Lehrkräfte können Konten deaktivieren.');
  const p=state.people.find(p=>p.id===id&&p.role==='student');
  if(!p)throw Error('Schülerkonto nicht gefunden.');
  const active=p.is_active===false;
  const name=p.display_name||p.username;
  const message=active?'Schülerkonto reaktivieren?':'Schülerkonto deaktivieren?';
  const notice=active?'Das Konto kann sich anschließend wieder anmelden.': 'Die Anmeldung wird gesperrt. Lieder und Aufnahmen bleiben gespeichert.';
  if(!await confirmStudentState(message,notice,name))return;
  const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'set_student_active',userId:id,active,confirmName:name}});
  await adminFunctionResult({data,error});
  state.page='people';await refresh();
  notify('Schülerkonto „'+name+'“ wurde '+(active?'reaktiviert.':'deaktiviert.')); 
}
function confirmStudentState(title,description,name){
  return new Promise(resolve=>{
    if(document.getElementById('deleteConfirmOverlay')){resolve(false);return;}
    const overlay=document.createElement('div');overlay.id='deleteConfirmOverlay';overlay.className='delete-confirm-overlay';
    const dialog=document.createElement('section');dialog.className='delete-confirm-dialog';
    dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
    const heading=document.createElement('h3');heading.textContent=title;
    const detail=document.createElement('p');detail.textContent=description;
    const student=document.createElement('p');student.className='delete-confirm-expected';student.textContent=name;
    const buttons=document.createElement('div');buttons.className='row delete-confirm-actions';
    const cancel=document.createElement('button');cancel.type='button';cancel.className='button-secondary';cancel.textContent='Abbrechen';
    const accept=document.createElement('button');accept.type='button';accept.className='button-secondary';accept.textContent='Ja, bestätigen';
    buttons.append(cancel,accept);dialog.append(heading,detail,student,buttons);overlay.append(dialog);document.body.append(overlay);
    const close=ok=>{document.removeEventListener('keydown',escape);overlay.remove();resolve(ok);};
    const escape=e=>{if(e.key==='Escape'){e.preventDefault();close(false);}};
    document.addEventListener('keydown',escape);
    cancel.addEventListener('click',()=>close(false));accept.addEventListener('click',()=>close(true));
    overlay.addEventListener('click',e=>{if(e.target===overlay)close(false);});cancel.focus();
  });
}
async function deleteStudent(id){
  if(!isTeacher())throw Error('Nur Lehrkräfte können Schülerkonten löschen.');
  const p=state.people.find(p=>p.id===id&&p.role==='student');
  if(!p)throw Error('Schülerkonto nicht gefunden.');
  const name=p.display_name||p.username;
  if(!await confirmNamedDelete('student',name))return;
  const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'delete_student',userId:id,confirmName:name}});
  await adminFunctionResult({data,error});
  state.page='people';await refresh();
  notify('Schülerkonto „'+name+'“ wurde gelöscht.');
}
async function deleteSong(){
  if(!isTeacher())throw Error('Nur Lehrkräfte können Lieder löschen.');
  const song=findSong();if(!song)throw Error('Lied nicht gefunden.');
  if(!await confirmNamedDelete('song',song.title))return;
  const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'delete_song',songId:song.id,confirmTitle:song.title,deleteAssociatedData:true}});
  const result=await adminFunctionResult({data,error});
  state.songId=null;state.page='songs';await refresh();
  const warning=(result.warnings||[]).join(' ');
  notify('Lied „'+song.title+'“ und '+(result.deletedRecordings||0)+' zugehörige Aufnahme(n) gelöscht.'+(warning?' Achtung: '+warning:''),!!warning);
}
async function resetStudent(id){const p=state.people.find(p=>p.id===id);if(!p||p.role!=='student')throw Error('Ungültiges Konto');if(!confirm('Neues Passwort für '+(p.display_name||p.username)+' erzeugen? Das alte Passwort wird ungültig.'))return;
  const {data,error}=await sb.functions.invoke('manage-students',{body:{action:'reset_password',userId:id}});if(error)throw error;if(!data?.ok)throw Error(data?.error||'Passwortänderung fehlgeschlagen.');showOneTimeCredentials(p.login_email||data.email,data.password,p.display_name||p.username);notify('Neues Passwort erzeugt.');}
function showOneTimeCredentials(email,password,name){const host=$('studentCreated');if(!host)return;const message=`WvH-Schulchor – persönliche Anmeldedaten\n\nHallo ${name},\n\nhier sind deine Zugangsdaten für den Schulchor:\nWebseite: https://geheimniss1234.github.io/Wvh-schulchor/preview/\nE-Mail: ${email}\nPasswort: ${password}\n\nBitte gib diese Daten nicht an andere weiter. Die Webseite wird erst nach unserem gemeinsamen Abschlusstest freigeschaltet.\n\nViele Grüße\nFrau Nolte`;
  host.innerHTML=`<div class="success-box"><h4>Zugangsdaten – nur jetzt sichtbar!</h4><p><b>E-Mail:</b> ${esc(email)}<br><b>Passwort:</b> <code>${esc(password)}</code></p><button type="button" class="button" id="copyInvite">Einladungstext kopieren</button><p class="tiny">Das Passwort wird nicht in unserer Profiltabelle gespeichert. Bitte den Text nur einzeln und geschützt an den betreffenden Schüler weitergeben.</p></div>`;
  $('copyInvite').onclick=async()=>{await navigator.clipboard.writeText(message);notify('Einladungstext kopiert.');};}
function mixSettings(){return state.recs.filter(r=>r.song_id===state.songId&&$('include_'+r.id)?.checked!==false).map(r=>({r,volume:Number($('gain_'+r.id)?.value??80)/100,offset:(Math.max(-10000,Math.min(10000,Number($('offset_'+r.id)?.value)||0))-Number(r.reference_lead_ms||0))/1000}));}
async function getMixerTracks(settings=mixSettings()){if(!settings.length)throw Error('Keine Stimmen für dieses Lied.');if(settings.length>24)throw Error('Bitte höchstens 24 Stimmen auf einmal mischen.');
  const ctx=state.audioContext||(state.audioContext=new (window.AudioContext||window.webkitAudioContext)());await ctx.resume();
  let tracks=await Promise.all(settings.map(async t=>{const {data,error}=await sb.storage.from('recordings').createSignedUrl(t.r.audio_path,900);if(error)throw error;const resp=await fetch(data.signedUrl);if(!resp.ok)throw Error('Audiodatei konnte nicht geladen werden');const buf=await ctx.decodeAudioData(await resp.arrayBuffer());return {...t,buffer:buf};}));return tracks;
}
async function getAccompanimentTrack(song=findSong()){
  if(!song?.accompaniment_path)return null;
  // AudioContext kann bei unterstützten MP4/WebM-Codecs auch die Tonspur eines Videos dekodieren.
  const {data,error}=await sb.storage.from('accompaniments').createSignedUrl(song.accompaniment_path,900);
  if(error)throw error;
  const resp=await fetch(data.signedUrl);if(!resp.ok)throw Error('Begleitmusik konnte nicht geladen werden.');
  const ctx=state.audioContext||(state.audioContext=new (window.AudioContext||window.webkitAudioContext)());
  try{return await ctx.decodeAudioData(await resp.arrayBuffer());}catch{throw Error('Die Tonspur dieser Begleitdatei konnte im Browser nicht gelesen werden. Versuche einen aktuellen Chrome- oder Edge-Browser oder lade eine MP3 hoch.');}
}
function stopMix(){
  state.mixToken=null;for(const src of state.studioSources){try{src.stop();src.disconnect();}catch{}}
  state.studioSources=[];for(const g of Object.values(state.liveMixGains||{})){try{g.disconnect();}catch{}}
  state.liveMixGains={};state.liveMixHeadroom=1;
}
function updateLiveGain(el){
  const id=el.dataset.gain;if(!id)return;const label=$('gainlabel_'+id);if(label)label.textContent=el.value+' %';
  const g=state.liveMixGains?.[id],ctx=state.audioContext;if(g&&ctx)g.gain.setTargetAtTime(Number(el.value)/100/state.liveMixHeadroom,ctx.currentTime,.025);
}
function trackDuration(t){return Math.max(0,t.offset)+Math.max(0,t.buffer.duration-Math.max(0,-t.offset));}
function addMixTrack(ctx,destination,buffer,volume,offset,start){
  const skip=Math.max(0,-offset);if(skip>=buffer.duration)return null;
  const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=volume;source.connect(gain).connect(destination);source.start(start+Math.max(0,offset),skip);return {source,gain};
}
async function playMix(){
  if(!isTeacher()||state.videoExport||state.audioExport)return;stopMix();
  const token=state.mixToken=Symbol(),songId=state.songId,owner=state.user?.id,status=$('studioStatus');
  if(status)status.textContent='Spuren werden geladen …';
  const song=findSong(),include=!!$('includeAccompaniment')?.checked,tracks=await getMixerTracks(),accompaniment=include?await getAccompanimentTrack(song):null;
  if(state.mixToken!==token||state.page!=='studio'||state.songId!==songId||state.user?.id!==owner)return;
  const ctx=state.audioContext,start=ctx.currentTime+.2,headroom=Math.max(1,Math.sqrt(tracks.length+(accompaniment?1:0)));state.liveMixHeadroom=headroom;
  if(accompaniment){const a=addMixTrack(ctx,ctx.destination,accompaniment,.8/headroom,0,start);if(a){state.studioSources.push(a.source);state.liveMixGains.backing=a.gain;}}
  for(const t of tracks){const a=addMixTrack(ctx,ctx.destination,t.buffer,Number($('gain_'+t.r.id)?.value??(t.volume*100))/100/headroom,t.offset,start);if(a){state.studioSources.push(a.source);state.liveMixGains[t.r.id]=a.gain;}}
  if(status)status.textContent='Mix wird abgespielt. Lautstärke live einstellbar.';
}

function wavFromBuffer(buffer){let n=buffer.numberOfChannels,frames=buffer.length,bytes=new ArrayBuffer(44+frames*n*2),dv=new DataView(bytes),pos=0;const str=s=>{for(const ch of s)dv.setUint8(pos++,ch.charCodeAt(0));},u16=v=>{dv.setUint16(pos,v,true);pos+=2;},u32=v=>{dv.setUint32(pos,v,true);pos+=4;};str('RIFF');u32(36+frames*n*2);str('WAVE');str('fmt ');u32(16);u16(1);u16(n);u32(buffer.sampleRate);u32(buffer.sampleRate*n*2);u16(n*2);u16(16);str('data');u32(frames*n*2);let channels=Array.from({length:n},(_,i)=>buffer.getChannelData(i));for(let i=0;i<frames;i++)for(let j=0;j<n;j++){let v=Math.max(-1,Math.min(1,channels[j][i]));dv.setInt16(pos,v<0?v*32768:v*32767,true);pos+=2;}return new Blob([bytes],{type:'audio/wav'});}
function mixDuration(tracks,accompaniment){return Math.max(0,...tracks.map(trackDuration),accompaniment?.duration||0);}
function saveMixFile(blob,filename){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000);
}
async function exportMix(){
  if(!isTeacher()||state.videoExport||state.audioExport)return;stopMix();
  const status=$('studioStatus'),owner=state.user.id,song=findSong(),include=!!$('includeAccompaniment')?.checked,settings=mixSettings();
  state.audioExport=true;try{
    if(status)status.textContent='Spuren werden geladen …';
    const tracks=await getMixerTracks(settings),accompaniment=include?await getAccompanimentTrack(song):null,rate=44100,duration=mixDuration(tracks,accompaniment);
    if(duration<=0||duration>600)throw Error('Die Mixdauer muss zwischen 0 und 10 Minuten liegen.');
    const out=new OfflineAudioContext(2,Math.max(1,Math.ceil(duration*rate)),rate),headroom=Math.max(1,Math.sqrt(tracks.length+(accompaniment?1:0)));
    if(accompaniment)addMixTrack(out,out.destination,accompaniment,.8/headroom,0,0);
    for(const t of tracks)addMixTrack(out,out.destination,t.buffer,t.volume/headroom,t.offset,0);
    if(status)status.textContent='WAV wird erstellt …';const mixed=await out.startRendering();
    if(state.user?.id!==owner)throw Error('Konto wurde gewechselt.');
    saveMixFile(wavFromBuffer(mixed),cleanFilename(song?.title||'Schulchor')+'-Mix.wav');if(status)status.textContent='WAV-Datei heruntergeladen.';
  }finally{state.audioExport=false;}
}
function abortVideoExport(){
  const job=state.videoExport;if(!job)return;job.cancelled=true;
  job.controller.abort();if(job.recorder?.state==='recording')try{job.recorder.stop();}catch{}
}
function ensureVideoJob(job){
  if(job.cancelled||state.videoExport!==job||state.user?.id!==job.owner||state.songId!==job.songId||state.page!=='studio')throw Error('Videoexport abgebrochen.');
}
function videoReady(video,signal){
  if(video.readyState>=2)return Promise.resolve();
  return new Promise((ok,fail)=>{let timer;const clean=()=>{clearTimeout(timer);video.removeEventListener('loadeddata',ready);video.removeEventListener('canplay',ready);video.removeEventListener('error',bad);signal?.removeEventListener('abort',cancelled);};
    const ready=()=>{clean();ok();},bad=()=>{clean();fail(Error('Ein Kameravideo kann in diesem Browser nicht gelesen werden.'))},cancelled=()=>{clean();fail(Error('Videoexport abgebrochen.'));};
    video.addEventListener('loadeddata',ready);video.addEventListener('canplay',ready);video.addEventListener('error',bad);signal?.addEventListener('abort',cancelled,{once:true});timer=setTimeout(bad,30000);if(signal?.aborted)cancelled();
  });
}
async function loadExportVideo(job,track){
  ensureVideoJob(job);
  const signed=throwIfError(await sb.storage.from('recordings').createSignedUrl(track.r.video_path,900));
  const res=await fetch(signed.signedUrl,{signal:job.controller.signal});if(!res.ok)throw Error('Ein Kameravideo konnte nicht geladen werden.');
  const blob=await res.blob();ensureVideoJob(job);job.videoBytes+=blob.size;
  if(job.videoBytes>400*1024*1024)throw Error('Die Videos sind zusammen größer als 400 MB. Bitte weniger Stimmen gleichzeitig auswählen.');
  const url=URL.createObjectURL(blob),video=document.createElement('video');video.muted=true;video.volume=0;video.playsInline=true;video.preload='auto';
  const tile={track,video,url,started:false,finished:false};job.tiles.push(tile);
  video.src=url;await videoReady(video,job.controller.signal);ensureVideoJob(job);
  const skip=Math.max(0,-track.offset);
  if(skip>.12&&(!Number.isFinite(video.duration)||skip<video.duration))await seekExportVideo(video,skip,job.controller.signal);
  ensureVideoJob(job);return tile;
}
function seekExportVideo(video,time,signal){
  if(Math.abs(video.currentTime-time)<.06)return Promise.resolve();
  return new Promise((ok,fail)=>{
    let timer;const clean=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);video.removeEventListener('error',bad);signal?.removeEventListener('abort',cancelled);};
    const done=()=>{clean();ok();},bad=()=>{clean();fail(Error('Ein Kameravideo lässt sich nicht zuverlässig zeitlich verschieben. Bitte einen anderen Browser oder eine kleinere Korrektur testen.'));},cancelled=()=>{clean();fail(Error('Videoexport abgebrochen.'));};
    video.addEventListener('seeked',done);video.addEventListener('error',bad);signal?.addEventListener('abort',cancelled,{once:true});timer=setTimeout(bad,12000);
    if(signal?.aborted){cancelled();return;}try{video.currentTime=time;}catch{bad();}
  });
}
function videoGrid(n,width,height){
  const cols=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/cols),gap=8,top=48;
  const w=(width-gap*(cols+1))/cols,h=(height-top-gap*(rows+1))/rows;
  return Array.from({length:n},(_,i)=>({x:gap+(i%cols)*(w+gap),y:top+gap+Math.floor(i/cols)*(h+gap),w,h}));
}
function drawVideoMix(job,canvas,seconds){
  const c=canvas.getContext('2d');if(!c)throw Error('Video-Zeichenfläche nicht verfügbar.');
  const width=canvas.width,height=canvas.height,grid=videoGrid(job.tiles.length,width,height);
  c.fillStyle='#111827';c.fillRect(0,0,width,height);c.fillStyle='#fff';c.font='bold 24px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(job.title,width/2,24,width-32);
  job.tiles.forEach((tile,i)=>{
    const {video,track}=tile,{x,y,w,h}=grid[i],desired=seconds-track.offset;
    const known=Number.isFinite(video.duration)?video.duration:track.buffer.duration;
    const within=seconds>=0&&desired>=0&&desired<known;
    c.fillStyle='#232b38';c.fillRect(x,y,w,h);
    if(!within){if(tile.started&&!video.paused)video.pause();return;}
    if(!tile.started){tile.started=true;if(Math.abs(video.currentTime-desired)>.08)video.currentTime=desired;video.play().catch(()=>{job.playError=Error('Ein Kameravideo konnte nicht automatisch abgespielt werden. Bitte Chrome oder Edge verwenden.');});}
    if(!video.seeking&&!video.ended&&Math.abs(video.currentTime-desired)>.28)video.currentTime=desired;
    if(!video.seeking&&!video.ended){const drift=desired-video.currentTime;video.playbackRate=Math.max(.95,Math.min(1.05,1+drift*.25));}
    if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
      const scale=Math.min(w/video.videoWidth,h/video.videoHeight),dw=video.videoWidth*scale,dh=video.videoHeight*scale;
      c.drawImage(video,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
    }
  });
}
async function exportChoirVideo(){
  if(!isTeacher())throw Error('Nur Lehrkräfte können Chorvideos exportieren.');
  if(state.videoExport||state.audioExport)return;
  if(!window.MediaRecorder||!window.HTMLCanvasElement?.prototype.captureStream)throw Error('Videoexport wird in diesem Browser nicht unterstützt. Bitte Chrome oder Edge am PC verwenden.');
  const song=findSong(),settings=mixSettings();
  if(!settings.some(t=>t.r.video_path))throw Error('Bitte mindestens eine Aufnahme mit Kameravideo auswählen.');
  if(!confirm('Das Chorvideo enthält die ausgewählten Kamerabilder und Gesangsspuren. Export nur bei vorliegender Freigabe durch die Schule und die betroffenen Personen. Die Datei wird lokal gespeichert.'))return;
  stopMix();const ctx=state.audioContext||(state.audioContext=new (window.AudioContext||window.webkitAudioContext)());
  const job={owner:state.user.id,songId:song.id,title:song.title,controller:new AbortController(),cancelled:false,tiles:[],videoBytes:0,sources:[],gains:[],streams:[],frame:null,recorder:null,playError:null};state.videoExport=job;
  const status=$('studioStatus'),canvas=$('videoMixCanvas'),cancel=$('cancelVideoExport'),include=!!$('includeAccompaniment')?.checked;
  const say=t=>{if(status?.isConnected)status.textContent=t;};if(cancel)cancel.hidden=false;
  const visibility=()=>{if(document.hidden){job.cancelReason='Der Videoexport wurde beendet, weil die Seite nicht mehr sichtbar war.';abortVideoExport();}};
  document.addEventListener('visibilitychange',visibility);
  try{
    await ctx.resume();ensureVideoJob(job);
    say('Audiospuren werden geladen …');const tracks=await getMixerTracks(settings);ensureVideoJob(job);
    const accompaniment=include?await getAccompanimentTrack(song):null;ensureVideoJob(job);
    const duration=mixDuration(tracks,accompaniment);if(duration<=0||duration>600)throw Error('Videoexport ist auf maximal 10 Minuten begrenzt.');
    const videos=tracks.filter(t=>t.r.video_path&&Math.max(0,-t.offset)<t.buffer.duration);
    if(!videos.length)throw Error('Keine verwendbaren Kameravideos ausgewählt.');
    for(let i=0;i<videos.length;i++){say('Kameravideos werden geladen ('+(i+1)+'/'+videos.length+') …');await loadExportVideo(job,videos[i]);}
    ensureVideoJob(job);
    const mime=['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
    if(!mime)throw Error('Kein unterstütztes Videoformat verfügbar.');
    const destination=ctx.createMediaStreamDestination(),visual=canvas.captureStream(24);
    job.streams.push(destination.stream,visual);canvas.hidden=false;
    const stream=new MediaStream([...visual.getVideoTracks(),...destination.stream.getAudioTracks()]);
    job.streams.push(stream);const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2200000,audioBitsPerSecond:128000});job.recorder=recorder;
    const chunks=[];let failure=null;
    const done=new Promise((resolve,reject)=>{
      recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
      recorder.onstop=()=>failure?reject(failure):resolve(new Blob(chunks,{type:recorder.mimeType||mime}));
      recorder.onerror=e=>{failure=Error('Videoexport fehlgeschlagen: '+errText(e.error||e));try{if(recorder.state!=='inactive')recorder.stop();else reject(failure);}catch{reject(failure);}};
    });done.catch(()=>{});
    drawVideoMix(job,canvas,-1);recorder.start(500);
    const start=ctx.currentTime+.2,headroom=Math.max(1,Math.sqrt(tracks.length+(accompaniment?1:0)));
    const add=(buffer,volume,offset)=>{const a=addMixTrack(ctx,destination,buffer,volume/headroom,offset,start);if(a){job.sources.push(a.source);job.gains.push(a.gain);}};
    if(accompaniment)add(accompaniment,.8,0);for(const t of tracks)add(t.buffer,t.volume,t.offset);
    const tick=()=>{
      if(job.cancelled||recorder.state==='inactive')return;
      try{
        ensureVideoJob(job);if(job.playError)throw job.playError;
        const seconds=ctx.currentTime-start;
        drawVideoMix(job,canvas,seconds);
        say('Chorvideo wird erstellt: '+humanDuration(Math.max(0,Math.min(duration,seconds)))+' / '+humanDuration(duration)+' · '+Math.round(Math.max(0,Math.min(1,seconds/duration))*100)+' %');
        if(seconds>=duration+.15){recorder.stop();return;}
        job.frame=requestAnimationFrame(tick);
      }catch(e){failure=e;try{recorder.stop();}catch{}}
    };
    job.frame=requestAnimationFrame(tick);
    const blob=await done;ensureVideoJob(job);if(!blob.size)throw Error('Das exportierte Video ist leer.');
    saveMixFile(blob,cleanFilename(song.title)+'-Chorvideo.'+(blob.type.includes('mp4')?'mp4':'webm'));say('Chorvideo mit Ton wurde heruntergeladen.');
  }catch(e){if(job.cancelled){say(job.cancelReason||'Videoexport abgebrochen.');return;}say('Videoexport fehlgeschlagen: '+errText(e));throw e;}
  finally{
    document.removeEventListener('visibilitychange',visibility);if(job.frame!==null)cancelAnimationFrame(job.frame);
    if(job.recorder?.state==='recording')try{job.recorder.stop();}catch{}
    for(const source of job.sources){try{source.stop();source.disconnect();}catch{}}
    for(const gain of job.gains){try{gain.disconnect();}catch{}}
    for(const t of job.tiles){try{t.video.pause();t.video.removeAttribute('src');t.video.load();}catch{}URL.revokeObjectURL(t.url);}
    for(const stream of job.streams)stream.getTracks().forEach(t=>t.stop());
    if(cancel)cancel.hidden=true;if(state.videoExport===job)state.videoExport=null;
  }
}

async function handleAction(button){const action=button.dataset.action;switch(action){case 'retry':await refresh();break;
  case 'request-reset':await requestPasswordReset();break;
  case 'logout':if(state.accountBusy||state.videoExport||state.audioExport)throw Error('Bitte den laufenden Vorgang zuerst abschließen.');if(state.pending?.submitting||state.countdownActive||state.recordFinishing||state.recorder?.state==='recording')throw Error('Bitte Aufnahme oder Abgabe zuerst abschließen.');if(!confirm('Möchtest du dich wirklich abmelden?\n\nTippe auf „OK“, um die Abmeldung zu bestätigen. Mit „Abbrechen“ bleibst du angemeldet.'))break;await sb.auth.signOut();await enterSession(null);break;
  case 'new-song':state.page='new-song';render();break;
  case 'save-song-status':await saveSongStatus();break;
  case 'save-assignments':await saveAssignments();break;
  case 'delete-song':await deleteSong();break;
  case 'upload-media':await uploadMedia();break;
  case 'remove-song-media':await removeSongMedia();break;
  case 'go-record':state.page='record';render();break;
  case 'refresh-mics':await refreshMics();notify('Mikrofone aktualisiert.');break;
  case 'choose-background':if(!state.countdownActive&&!state.recordFinishing&&state.recorder?.state!=='recording')$('customBackgroundFile')?.click();break;
  case 'camera-test':if(!state.countdownActive&&state.recorder?.state!=='recording')await festivePreview();break;
  case 'camera-off':if(!state.countdownActive&&state.recorder?.state!=='recording'){festiveStop();$('cameraEnabled').checked=false;}break;
  case 'toggle-lyrics':{const panel=$('lyricsPanel');if(panel)panel.hidden=!panel.hidden;break;}
  case 'save-lyrics':await saveLyrics();break;
  case 'import-track':await importTrack();break;
  case 'preview-guide':await previewGuide();break;
  case 'stop-guide':if(!state.countdownActive&&state.recorder?.state!=='recording'){stopGuide();if($('guideStatus'))$('guideStatus').textContent='Wiedergabe gestoppt.';}break;
  case 'clear-guide':if(!state.countdownActive&&state.recorder?.state!=='recording')clearGuide();break;
  case 'start-record':await startRecord();break;
  case 'stop-record':finishRecord();break;
  case 'discard-record':if(state.pending?.submitting)throw Error('Bitte die Abgabe zuerst abschließen.');clearPending();renderReview();const el=$('reviewArea');if(el)el.innerHTML='';notify('Aufnahme verworfen. Du kannst neu aufnehmen.');break;
  case 'submit-record':await submitRecord();break;
  case 'play-mix':await playMix();break;
  case 'stop-mix':stopMix();if($('studioStatus'))$('studioStatus').textContent='Wiedergabe gestoppt.';break;
  case 'export-mix':await exportMix();break;
  case 'export-video':await exportChoirVideo();break;
  case 'cancel-video':abortVideoExport();break;
}}
async function onClick(e){const button=e.target.closest('button');if(!button)return;
  try{if(button.dataset.page){if(state.accountBusy||state.videoExport||state.audioExport)throw Error('Bitte den laufenden Vorgang zuerst abschließen.');if(state.pending?.submitting)throw Error('Bitte die Abgabe zuerst abschließen.');if(state.countdownActive||state.recordFinishing||state.recorder?.state==='recording')throw Error('Bitte zuerst die Aufnahme beenden.');stopMix();state.page=button.dataset.page;render();return;}
    if(button.dataset.openSong){state.songId=button.dataset.openSong;state.page='song';render();return;}
    if(button.dataset.listen){await listenRecord(button.dataset.listen);return;}
    if(button.dataset.guideToggle){button.disabled=true;try{await toggleGuideApproval(button.dataset.guideToggle);}finally{if(button.isConnected)button.disabled=false;}return;}
    if(button.dataset.downloadAudio||button.dataset.downloadVideo){button.disabled=true;try{await downloadRecording(button.dataset.downloadAudio||button.dataset.downloadVideo,button.dataset.downloadVideo?'video':'audio');}finally{if(button.isConnected)button.disabled=false;}return;}
    if(button.dataset.deleteOwnRecording){await deleteOwnRecording(button.dataset.deleteOwnRecording);return;}
    if(button.dataset.deleteIncomingRecording){await deleteIncomingRecording(button.dataset.deleteIncomingRecording);return;}
    if(button.dataset.saveRecStatus){await saveRecStatus(button.dataset.saveRecStatus);return;}
    if(button.dataset.resetStudent){await resetStudent(button.dataset.resetStudent);return;}
    if(button.dataset.toggleStudent){button.disabled=true;try{await toggleStudentActive(button.dataset.toggleStudent);}finally{if(button.isConnected)button.disabled=false;}return;}
    if(button.dataset.deleteStudent){button.disabled=true;try{await deleteStudent(button.dataset.deleteStudent);}finally{if(button.isConnected)button.disabled=false;}return;}
    if(button.dataset.action){button.disabled=true;try{await handleAction(button);}finally{if(button.isConnected)button.disabled=false;}}
  }catch(e){console.error(e);notify(errText(e),true);}}
async function onSubmit(e){const form=e.target;if(!['loginForm','songCreateForm','createStudentForm','changePasswordForm','recoverPasswordForm'].includes(form.id))return;e.preventDefault();try{
  if(form.id==='loginForm')await login(form);if(form.id==='songCreateForm')await createSong(form);if(form.id==='createStudentForm')await createStudent(form);if(form.id==='changePasswordForm')await changePassword(form);if(form.id==='recoverPasswordForm')await recoverPassword(form);
}catch(err){notify(errText(err),true);}}
async function onChange(e){const el=e.target;try{if(el.id==='customBackgroundFile'){const f=el.files?.[0];el.value='';await setCustomBackground(f);return;}if(el.id==='guideFile'){const f=el.files?.[0];stopGuide();state.guideFile=null;state.guideRecId=null;if($('guideOwn'))$('guideOwn').value='';$('guideStatus').textContent='Keine Gesangshilfe ausgewählt.';if(f){if(!f.size||f.size>maxUpload){el.value='';throw Error('Gesangshilfe muss zwischen 1 Byte und 48 MB groß sein.');}state.guideFile=f;$('guideStatus').textContent='Ausgewählt: '+f.name;}return;}if(el.id==='guideOwn'){const id=el.value;clearGuide();if(id&&guideChoice(id,state.songId)){state.guideRecId=id;el.value=id;$('guideStatus').textContent=id.startsWith('own:')?'Eigene Aufnahme ausgewählt.':'Freigegebene Stimme ausgewählt.';}return;}}catch(err){notify(errText(err),true);return;}if(el.id==='cameraEnabled'&&!el.checked&&!state.countdownActive&&state.recorder?.state!=='recording')festiveStop();if(el.id==='recSongSelect'){if(state.pending?.submitting||state.recordFinishing||state.countdownActive||state.recorder?.state==='recording'){el.value=state.songId;notify('Aufnahme oder Abgabe erst beenden.',true);return;}clearPending();state.songId=el.value;render();}else if(el.id==='studioSong'){if(state.videoExport||state.audioExport){el.value=state.songId;notify('Bitte Export zuerst abschließen oder abbrechen.',true);return;}stopMix();state.songId=el.value;render();}else if(el.dataset.gain){const lab=$('gainlabel_'+el.dataset.gain);if(lab)lab.textContent=el.value+' %';}}
async function main(){if(!window.supabase?.createClient){$('app').innerHTML='<section class="panel centered"><h2>Verbindung nicht verfügbar</h2><p>Die Supabase-Bibliothek konnte nicht geladen werden. Bitte Internetverbindung und Browser-Sperren prüfen.</p></section>';return;}
  const hash=new URLSearchParams(location.hash.slice(1)),recovery=hash.get('type')==='recovery';
  sb=window.supabase.createClient(CONFIG.url,CONFIG.publishableKey,{auth:recovery?{persistSession:false,autoRefreshToken:false,detectSessionInUrl:true,storageKey:'wvh-recovery-session'}:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  if(recovery){
    $('app').addEventListener('submit',onSubmit);
    const {data,error}=await sb.auth.getSession();
    const session=data?.session;
    if(error||!session?.user||!hash.get('access_token')){$('app').innerHTML='<section class="panel centered"><h2>Reset-Link ungültig oder abgelaufen</h2><p><a href="'+esc(location.pathname)+'">Neuen Link anfordern</a></p></section>';return;}
    const user=throwIfError(await sb.auth.getUser())?.user;
    if(!user||user.id!==session.user.id)throw Error('Reset-Sitzung ungültig.');
    state.recoveryUser=user.id;state.recoveryEmail=user.email;history.replaceState(null,'',location.pathname);$('app').innerHTML=recoveryView();return;
  }
  $('app').addEventListener('click',onClick);$('app').addEventListener('submit',onSubmit);$('app').addEventListener('change',onChange);$('app').addEventListener('input',e=>{const el=e.target;if(el.id==='backingVolume'){const m=$('recMedia')?.querySelector('audio,video');if(m)m.volume=Number(el.value)/100;if(state.recordBackingGain)state.recordBackingGain.gain.value=Number(el.value)/100;}if(el.id==='guideVolume'&&state.guideGain)state.guideGain.gain.value=Number(el.value)/100;if(el.dataset.gain)updateLiveGain(el);});
  const {data,error}=await sb.auth.getSession();if(error)notify(errText(error),true);await enterSession(data?.session||null);
  sb.auth.onAuthStateChange((event,session)=>{if(event==='INITIAL_SESSION')return;setTimeout(()=>{enterSession(session).catch(err=>notify(errText(err),true));},0);});
}
main().catch(err=>{console.error(err);notify('Start fehlgeschlagen: '+errText(err),true);});
