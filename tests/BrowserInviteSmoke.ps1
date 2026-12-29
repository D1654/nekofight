# Windows PowerShell 5.1 + Microsoft Edge. Starts isolated headless browser profiles.
param(
    [uri]$BaseUrl = 'http://127.0.0.1:8788/',
    [int]$TimeoutSec = 45,
    [string]$EdgePath,
    [switch]$StyleDiagnosticOnly
)
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($EdgePath)) { $EdgePath = Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'Microsoft\Edge\Application\msedge.exe' }
if (-not (Test-Path -LiteralPath $EdgePath -PathType Leaf)) { throw "Edge not found: $EdgePath. Specify -EdgePath." }
if ($BaseUrl.Scheme -notin 'http','https' -or $BaseUrl.Query -or $BaseUrl.Fragment) { throw 'Use the HTTP(S) game homepage without query or fragment.' }
$BaseUrl = [uri]($BaseUrl.AbsoluteUri.TrimEnd('/') + '/')
$profiles = @{}

function Start-TestPage {
    $profile = Join-Path $env:TEMP ('neko-invite-' + [guid]::NewGuid().ToString('N'))
    $flags = @('--headless=new','--no-first-run','--no-default-browser-check',
        '--use-angle=swiftshader','--enable-unsafe-swiftshader','--remote-debugging-port=0',
        "--user-data-dir=""$profile""",'about:blank')
    $proc = Start-Process -FilePath $EdgePath -ArgumentList $flags -PassThru -WindowStyle Hidden
    $profiles[$profile] = $proc
    $portFile = Join-Path $profile 'DevToolsActivePort'
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $tab = $null
    do {
        if ($proc.HasExited -or $timer.Elapsed.TotalSeconds -gt $TimeoutSec) { throw 'Failed to start the test browser.' }
        Start-Sleep -Milliseconds 200
        if (Test-Path -LiteralPath $portFile) {
            try { $port = (Get-Content -LiteralPath $portFile -TotalCount 1 -ErrorAction Stop).Trim() } catch { $port = $null }
            if ($port) {
                try {
                    $tabs = (Invoke-WebRequest "http://127.0.0.1:$port/json/list" -UseBasicParsing -TimeoutSec 2).Content | ConvertFrom-Json
                    $tab = $tabs | Where-Object { $_.type -eq 'page' -and $_.url -eq 'about:blank' } | Select-Object -First 1
                } catch { $tab = $null }
            }
        }
    } until ($tab -and $tab.webSocketDebuggerUrl)
    $socket = [Net.WebSockets.ClientWebSocket]::new()
    $null = $socket.ConnectAsync([uri]$tab.webSocketDebuggerUrl, [Threading.CancellationToken]::None).GetAwaiter().GetResult()
    return $socket
}

function Invoke-Page($socket, $method, $params) {
    $cancel = [Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds($TimeoutSec))
    try {
        $json = @{id=1;method=$method;params=$params} | ConvertTo-Json -Compress -Depth 8
        $msg = [ArraySegment[byte]]::new([Text.Encoding]::UTF8.GetBytes($json))
        $null = $socket.SendAsync($msg,[Net.WebSockets.WebSocketMessageType]::Text,$true,$cancel.Token).GetAwaiter().GetResult()
        $buf = [byte[]]::new(65536)
        do {
            $stream = [IO.MemoryStream]::new()
            do {
                $part = $socket.ReceiveAsync([ArraySegment[byte]]::new($buf),$cancel.Token).GetAwaiter().GetResult()
                if ($part.MessageType -eq 'Close') { throw 'Edge closed the page unexpectedly.' }
                $stream.Write($buf,0,$part.Count)
            } until ($part.EndOfMessage)
            $reply = [Text.Encoding]::UTF8.GetString($stream.ToArray()) | ConvertFrom-Json
            $stream.Dispose()
        } until ($reply.id -eq 1)
        if ($reply.error) { throw $reply.error.message }
        if ($reply.result.exceptionDetails) { throw $reply.result.exceptionDetails.exception.description }
        return $reply.result
    } finally { $cancel.Dispose() }
}

function Eval-Page($socket, $expression) {
    $result = Invoke-Page $socket 'Runtime.evaluate' @{expression=$expression;returnByValue=$true}
    return $result.result.value
}

function Eval-PagePromise($socket, $expression) {
    $result = Invoke-Page $socket 'Runtime.evaluate' @{expression=$expression;returnByValue=$true;awaitPromise=$true}
    return $result.result.value
}

function Wait-Page($socket, $label, $condition) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        Start-Sleep -Milliseconds 200
        if (Eval-Page $socket "Boolean($condition)") { return }
    } while ($timer.Elapsed.TotalSeconds -lt $TimeoutSec)
    $details = Eval-Page $socket "JSON.stringify({url:location.href,status:document.getElementById('room-status')?.textContent,count:document.getElementById('roster-count')?.textContent})"
    throw "Timeout waiting for $label. $details"
}

function Open-Game($socket, $url) {
    $response = Invoke-Page $socket 'Page.navigate' @{url=$url}
    if ($response.errorText) { throw $response.errorText }
    Wait-Page $socket 'game renderer' "document.querySelector('#loading.ready')"
}

function Assert-NoPageErrors($socket, $label) {
    $errors = Eval-Page $socket "JSON.stringify(window.__e2eErrors||[])"
    if ($errors -and $errors -ne '[]') { throw "$label has JavaScript errors: $errors" }
}

function Set-Viewport($socket, [int]$width, [int]$height) {
    $orientationType = if ($width -gt $height) { 'landscapePrimary' } else { 'portraitPrimary' }
    $angle = if ($width -gt $height) { 90 } else { 0 }
    $null = Invoke-Page $socket 'Emulation.setDeviceMetricsOverride' @{
        width=$width;height=$height;deviceScaleFactor=1;mobile=$true
        screenWidth=$width;screenHeight=$height;screenOrientation=@{type=$orientationType;angle=$angle}
    }
    $null = Invoke-Page $socket 'Emulation.setTouchEmulationEnabled' @{enabled=$true;maxTouchPoints=5}
}

function Set-DesktopViewport($socket) {
    $null = Invoke-Page $socket 'Emulation.setDeviceMetricsOverride' @{width=1280;height=800;deviceScaleFactor=1;mobile=$false;screenWidth=1280;screenHeight=800}
    $null = Invoke-Page $socket 'Emulation.setTouchEmulationEnabled' @{enabled=$false}
}

function Click-PageElement($socket, [string]$selector) {
    $point = Eval-Page $socket "JSON.stringify((()=>{const e=document.querySelector('$selector'),r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,visible:!!(r.width&&r.height)}})())" | ConvertFrom-Json
    if (-not $point.visible) { throw "Cannot click hidden mobile control: $selector" }
    $null = Invoke-Page $socket 'Input.dispatchMouseEvent' @{type='mouseMoved';x=[double]$point.x;y=[double]$point.y;button='none'}
    $null = Invoke-Page $socket 'Input.dispatchMouseEvent' @{type='mousePressed';x=[double]$point.x;y=[double]$point.y;button='left';clickCount=1}
    $null = Invoke-Page $socket 'Input.dispatchMouseEvent' @{type='mouseReleased';x=[double]$point.x;y=[double]$point.y;button='left';clickCount=1}
}

$ownerPage = $guestPage = $null
try {
    # Assert production artifacts are actually served, not just present in the source tree.
    $manifestResponse = Invoke-WebRequest -Uri ([uri]::new($BaseUrl,'app.webmanifest')) -UseBasicParsing -TimeoutSec 10
    if ($manifestResponse.StatusCode -ne 200) { throw 'app.webmanifest was not served.' }
    $manifest = [Text.Encoding]::UTF8.GetString($manifestResponse.RawContentStream.ToArray()) | ConvertFrom-Json
    if (-not $manifest.icons -or $manifest.icons.Count -lt 2) { throw 'Web app manifest has no install icons.' }
    foreach ($icon in $manifest.icons) {
        $iconResponse = Invoke-WebRequest -Uri ([uri]::new($BaseUrl,$icon.src)) -UseBasicParsing -TimeoutSec 10
        if ($iconResponse.StatusCode -ne 200 -or $iconResponse.RawContentLength -lt 1000) { throw "Manifest icon failed to load: $($icon.src)" }
    }
    foreach ($iconPath in @('favicon.svg','apple-touch-icon.png')) {
        $iconResponse = Invoke-WebRequest -Uri ([uri]::new($BaseUrl,$iconPath)) -UseBasicParsing -TimeoutSec 10
        if ($iconResponse.StatusCode -ne 200 -or $iconResponse.RawContentLength -lt 1000) { throw "App icon failed to load: $iconPath" }
    }
    $requiredSounds = @('fall.wav','purr.wav','roll.wav','tap.wav','tap2.wav','voice-bear.wav','voice-bunny.wav','voice-cat.wav','voice-dog.wav','voice-fox.wav','voice-picture.wav')
    foreach ($sound in $requiredSounds) {
        $soundResponse = Invoke-WebRequest -Uri ([uri]::new($BaseUrl,"sounds/$sound")) -UseBasicParsing -TimeoutSec 10
        if ($soundResponse.StatusCode -ne 200 -or $soundResponse.RawContentLength -lt 1000) { throw "Game sound asset failed to load: sounds/$sound" }
    }
    foreach ($sound in @('meow1','meow2','meow3','meow4','mew1','mew2','pat','pats','rub','drop','fall','roll','purr','sleep')) {
        $soundPath = "sounds/catcursor-live/$sound.mp3"
        $soundResponse = Invoke-WebRequest -Uri ([uri]::new($BaseUrl,$soundPath)) -UseBasicParsing -TimeoutSec 10
        if ($soundResponse.StatusCode -ne 200 -or $soundResponse.RawContentLength -lt 1000) { throw "Cat Cursor web sound asset failed to load: $soundPath" }
    }
    $swResponse = Invoke-WebRequest -Uri ([uri]::new($BaseUrl,'sw.js')) -UseBasicParsing -TimeoutSec 10
    $swSource = if ($swResponse.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($swResponse.RawContentStream.ToArray()) } else { [string]$swResponse.Content }
    foreach ($sound in $requiredSounds) {
        if (-not $swSource.Contains("./sounds/$sound")) { throw "Service-worker app shell does not precache sounds/$sound" }
    }
    if (-not $swSource.Contains('sounds/catcursor-live/${name}.mp3')) { throw 'Service worker does not precache the common Cat Cursor web sound assets.' }
    $gameResponse = Invoke-WebRequest -Uri ([uri]::new($BaseUrl,'game.js')) -UseBasicParsing -TimeoutSec 10
    $gameSource = if ($gameResponse.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($gameResponse.RawContentStream.ToArray()) } else { [string]$gameResponse.Content }
    $touchSourceChecks = @(
        "canvas.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;touchMode=false;Object.assign(mouse,worldPoint(e));}",
        "canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){e.preventDefault();return;}touchMode=false;",
        'touchMode=true;pad.setPointerCapture(e.pointerId);point(e);',
        "const release=()=>{touchMove.x=touchMove.y=0;touchMove.active=false;stick.style.transform='translate(0,0)';};",
        'f.targetX=touchMode?p.x:mouse.x;f.targetY=touchMode?p.y:mouse.y;',
        'else {f.keyboardTarget=false;if(!touchMode){f.targetX=clamp(mouse.x,0,W);f.targetY=clamp(mouse.y,0,H);}}'
    )
    foreach ($requiredSource in $touchSourceChecks) {
        if (-not $gameSource.Contains($requiredSource)) { throw "Touch isolation/joystick invariant missing from served game.js: $requiredSource" }
    }

    $ownerPage = Start-TestPage
    $guestPage = Start-TestPage
    $errorProbe = "window.__e2eErrors=[];addEventListener('error',e=>window.__e2eErrors.push(e.message||'script error'));addEventListener('unhandledrejection',e=>window.__e2eErrors.push(String(e.reason)));"
    $packetProbe = @'
(()=>{window.__wsReceived={special:[],states:[]};const originalParse=JSON.parse;JSON.parse=function(data,reviver){const packet=originalParse.call(this,data,reviver);if(packet&&['style','join','created','joined','action'].includes(packet.type)){window.__wsReceived.special.push(packet);}else if(packet&&packet.type==='state'){window.__wsReceived.states.push(packet);if(window.__wsReceived.states.length>4)window.__wsReceived.states.shift();}return packet;};})();
'@
    foreach ($page in @($ownerPage,$guestPage)) {
        $null = Invoke-Page $page 'Page.addScriptToEvaluateOnNewDocument' @{source=$errorProbe}
        Set-DesktopViewport $page
    }

    Open-Game $ownerPage $BaseUrl.AbsoluteUri
    # In headless Edge a service-worker registration can be held in installing
    # even though the production script and every precached resource are served
    # correctly. The HTTP checks above are the portable SW/asset assertion.
    # Record the runtime state for diagnostics but do not block the game smoke.
    $swReady = $false
    try { $swReady = [bool](Eval-PagePromise $ownerPage "navigator.serviceWorker.getRegistration().then(r=>Boolean(r&&r.active&&r.active.state==='activated'))") } catch { $swReady = $false }
    $null = Eval-Page $ownerPage "document.getElementById('create').click()"
    Wait-Page $ownerPage 'host invite URL' "new URL(location.href).searchParams.get('room')?.match(/^[A-HJ-NP-Z2-9]{6}$/) && !document.getElementById('share-invite').hidden && !document.getElementById('invite-code').hidden"
    $inviteData = Eval-Page $ownerPage "JSON.stringify({href:location.href,code:document.getElementById('invite-code').textContent})" | ConvertFrom-Json
    $hostUrl = [uri]$inviteData.href
    $roomCode = $hostUrl.Query -replace '^\?room=',''
    if ($hostUrl.GetLeftPart([UriPartial]::Authority) -ne $BaseUrl.GetLeftPart([UriPartial]::Authority) -or
        $roomCode -cnotmatch '^[A-HJ-NP-Z2-9]{6}$' -or $inviteData.code -notmatch [regex]::Escape($roomCode)) {
        throw "Unexpected host room URL/code: $($inviteData.href), $($inviteData.code)"
    }
    # Exactly what the UI's invitation button shares: same origin + room query.
    $inviteUrl = [uri]([uri]::new($BaseUrl, '?room=' + $roomCode).AbsoluteUri)

    Open-Game $guestPage $inviteUrl.AbsoluteUri
    $paired = "!document.getElementById('leave').hidden && document.getElementById('leave').getClientRects().length>0 && document.getElementById('roster-count').textContent.replace(/\s/g,'')==='2/8'"
    Wait-Page $guestPage 'guest to join automatically' $paired
    Wait-Page $ownerPage 'owner to see guest' $paired
    foreach ($page in @($ownerPage,$guestPage)) { $null = Eval-Page $page $packetProbe }
    # Trace actual packets after the sockets are open. This distinguishes a UI
    # change-handler failure from a relay/host-state failure in the role test.
    $wsProbe = @'
window.__wsSent=[];const nativeSend=WebSocket.prototype.send;
WebSocket.prototype.send=function(data){try{const p=JSON.parse(String(data));if(p&&['style','action'].includes(p.type))window.__wsSent.push(p);}catch{}return nativeSend.call(this,data);};
'@
    $null = Eval-Page $guestPage $wsProbe
    $hostStateProbe = @'
window.__lastSentState=null;const nativeSend=WebSocket.prototype.send;
WebSocket.prototype.send=function(data){try{const p=JSON.parse(String(data));if(p&&p.type==='state')window.__lastSentState=(p.players||[]).map(x=>({id:x.id,name:x.name,style:x.style}));}catch{}return nativeSend.call(this,data);};
'@
    $null = Eval-Page $ownerPage $hostStateProbe
    # A guest style selection must update its host-side cat and both sides must render the changed style.
    $guestPickerEnabled = Eval-Page $guestPage "!document.getElementById('style-picker').disabled"
    $null = Eval-Page $guestPage "(()=>{const x=document.getElementById('style-picker');x.value='6';x.dispatchEvent(new Event('change',{bubbles:true}));return true})()"
    Wait-Page $ownerPage 'host to render guest Fox style' "(()=>{const r=document.querySelectorAll('#roster .roster-row')[1],a=r?.querySelector('.avatar');return !!r&&r.textContent.includes('Fox')&&a&&getComputedStyle(a).backgroundColor==='rgb(226, 100, 43)'})()"
    # Sound cues are relayed with the same state snapshots: the guest hears its
    # own input immediately, while the host should hear the guest's Fox voice
    # exactly once when the authoritative simulation echoes it.
    $audioSpy = @'
window.__audioProbe={plays:[]};
HTMLMediaElement.prototype.play=function(){window.__audioProbe.plays.push(new URL(this.currentSrc||this.src,location.href).pathname);return Promise.resolve();};
'@
    foreach ($page in @($ownerPage,$guestPage)) { $null = Eval-Page $page $audioSpy }
    $null = Invoke-Page $guestPage 'Input.dispatchKeyEvent' @{type='keyDown';key='m';code='KeyM';windowsVirtualKeyCode=77}
    $null = Invoke-Page $guestPage 'Input.dispatchKeyEvent' @{type='keyUp';key='m';code='KeyM';windowsVirtualKeyCode=77}
    Wait-Page $ownerPage 'host to hear remote Fox voice cue' "window.__audioProbe.plays.some(x=>/^\/sounds\/catcursor-live\/yip[1-3]\.mp3$/.test(x))"
    $styleGuestToHost = Eval-Page $ownerPage @'
JSON.stringify((()=>{const rows=[...document.querySelectorAll('#roster .roster-row')];return{count:rows.length,text:rows[1]?.textContent||'',avatar:rows[1]?.querySelector('.avatar')&&getComputedStyle(rows[1].querySelector('.avatar')).backgroundColor}})())
'@ | ConvertFrom-Json
    if (-not $StyleDiagnosticOnly -and ($styleGuestToHost.count -ne 2 -or -not $styleGuestToHost.text.Contains('Fox') -or $styleGuestToHost.avatar -ne 'rgb(226, 100, 43)')) {
        $guestStyleTrace = Eval-Page $guestPage "JSON.stringify({picker:document.getElementById('style-picker').value,enabled:!document.getElementById('style-picker').disabled,sent:(window.__wsSent||[]).slice(-12)})" | ConvertFrom-Json
        $hostStyleTrace = Eval-Page $ownerPage "JSON.stringify(window.__wsReceived||{})" | ConvertFrom-Json
        $hostSentTrace = Eval-Page $ownerPage "JSON.stringify(window.__lastSentState)" | ConvertFrom-Json
        throw "Guest-to-host role synchronization failed: host=$($styleGuestToHost | ConvertTo-Json -Compress); guest=$($guestStyleTrace | ConvertTo-Json -Compress -Depth 5); hostPackets=$($hostStyleTrace | ConvertTo-Json -Compress -Depth 8); hostSentState=$($hostSentTrace | ConvertTo-Json -Compress -Depth 5)"
    }
    # A host's selection must propagate to the guest's remote-cat sprite too.
    $hostPickerEnabled = Eval-Page $ownerPage "!document.getElementById('style-picker').disabled"
    $null = Eval-Page $ownerPage "(()=>{const x=document.getElementById('style-picker');x.value='8';x.dispatchEvent(new Event('change',{bubbles:true}));return true})()"
    Wait-Page $guestPage 'guest to render host Bear style' "(()=>{const r=document.querySelectorAll('#roster .roster-row')[1],a=r?.querySelector('.avatar');return !!r&&r.textContent.includes('Bear')&&a&&getComputedStyle(a).backgroundColor==='rgb(138, 90, 58)'})()"
    $styleHostToGuest = Eval-Page $guestPage @'
JSON.stringify((()=>{const rows=[...document.querySelectorAll('#roster .roster-row')];return{count:rows.length,text:rows[1]?.textContent||'',avatar:rows[1]?.querySelector('.avatar')&&getComputedStyle(rows[1].querySelector('.avatar')).backgroundColor,selector:document.getElementById('style-picker').value}})())
'@ | ConvertFrom-Json
    if ($StyleDiagnosticOnly) {
        $hostStyleTrace = Eval-Page $ownerPage "JSON.stringify({picker:document.getElementById('style-picker').value,sent:window.__lastSentState,received:(window.__wsReceived.special||[]).filter(x=>x.type==='style')})" | ConvertFrom-Json
        $guestStateTrace = Eval-Page $guestPage "JSON.stringify((window.__wsReceived.states||[]).slice(-2).map(s=>(s.players||[]).map(x=>({id:x.id,name:x.name,style:x.style}))))" | ConvertFrom-Json
        Write-Output "STYLE_DIAGNOSTIC: guestToHost=$($styleGuestToHost | ConvertTo-Json -Compress); guestAfterHostChange=$($styleHostToGuest | ConvertTo-Json -Compress); selectors host/guest=$hostPickerEnabled/$guestPickerEnabled; hostOutbound=$($hostStyleTrace | ConvertTo-Json -Compress -Depth 6); guestReceived=$($guestStateTrace | ConvertTo-Json -Compress -Depth 6)"
        return
    }
    if (-not $guestPickerEnabled -or -not $hostPickerEnabled -or $styleHostToGuest.count -ne 2 -or
        -not $styleHostToGuest.text.Contains('Bear') -or $styleHostToGuest.avatar -ne 'rgb(138, 90, 58)') {
        $hostStyleTrace = Eval-Page $ownerPage "JSON.stringify({picker:document.getElementById('style-picker').value,roster:[...document.querySelectorAll('#roster .roster-row')].map(x=>x.textContent),sent:window.__lastSentState})" | ConvertFrom-Json
        $guestStateTrace = Eval-Page $guestPage "JSON.stringify((window.__wsReceived.states||[]).slice(-1).map(s=>(s.players||[]).map(x=>({id:x.id,name:x.name,style:x.style}))))" | ConvertFrom-Json
        throw "Host-to-guest role synchronization failed (selectors enabled host/guest=$hostPickerEnabled/$guestPickerEnabled): guestRoster=$($styleHostToGuest | ConvertTo-Json -Compress -Depth 5); host=$($hostStyleTrace | ConvertTo-Json -Compress -Depth 5); guestState=$($guestStateTrace | ConvertTo-Json -Compress -Depth 6)"
    }
    Assert-NoPageErrors $ownerPage 'Room host'
    Assert-NoPageErrors $guestPage 'Room guest'

    $null = Eval-Page $ownerPage "document.getElementById('leave').click()"
    $offline = @'
!new URL(location.href).searchParams.has('room') &&
['create','join','room'].every(id=>{const el=document.getElementById(id);return el && !el.disabled && el.getClientRects().length}) &&
!document.getElementById('leave').getClientRects().length &&
document.getElementById('roster-count').textContent.replace(/\s/g,'')==='1/8'
'@
    Wait-Page $ownerPage 'host to leave room' $offline
    Wait-Page $guestPage 'guest to return to practice' $offline
    Open-Game $guestPage $inviteUrl.AbsoluteUri
    Wait-Page $guestPage 'expired invite to recover to practice' "($offline) && document.getElementById('room-status').textContent.trim().length>0"

    # Exercise HTTPS mixed-content recovery with a stale remembered loopback
    # relay. The local HTTP smoke cannot negotiate TLS, so the live assertion is
    # conditional; production game.js is still inspected for the resolver path.
    $relayResolverChecks = @(
        "if(location.protocol==='https:'&&url.protocol==='ws:')",
        "['localhost','127.0.0.1','::1','[::1]'].includes(url.hostname)",
        "url.protocol='wss:'"
    )
    $localGameSourcePath = Join-Path $PSScriptRoot '..\web\game.js'
    $localGameSource = Get-Content -LiteralPath $localGameSourcePath -Raw
    foreach ($requiredRelaySource in $relayResolverChecks) {
        if (-not $localGameSource.Contains($requiredRelaySource)) { throw "Secure relay resolver invariant missing from source web/game.js: $requiredRelaySource" }
    }
    $relayRecovery = 'not exercised on an HTTP test origin (requires HTTPS/WSS).'
    if ($BaseUrl.Scheme -eq 'https') {
        $null = Eval-Page $guestPage "localStorage.setItem('neko-relay','ws://localhost:8787/ws');location.reload()"
        Wait-Page $guestPage 'secure relay settings after reload' "document.querySelector('#loading.ready') && document.getElementById('relay').value==='wss://'+location.host+'/ws'"
        $resolvedRelay = Eval-Page $guestPage "document.getElementById('relay').value"
        if ($resolvedRelay -ne ('wss://' + $BaseUrl.Authority + '/ws')) { throw "HTTPS stale localhost relay was not upgraded: $resolvedRelay" }
        $relayRecovery = 'HTTPS stale localhost ws setting upgraded to same-origin wss.'
    }

    # The invite/expired-room navigation above changes the page document, so
    # attach action instrumentation once NativePose exists in this final doc.
    $actionProbe = @'
window.__actionProbe={plays:[],heldTrue:0,heldFalse:0,wasHeld:false,releaseObserved:false};
const pose=window.NativePose;if(!pose||typeof pose.play!=='function'||typeof pose.step!=='function')throw new Error('NativePose unavailable for action probe');
const originalPlay=pose.play.bind(pose),originalStep=pose.step.bind(pose);
pose.play=(anim,action,restart)=>{window.__actionProbe.plays.push(String(action));return originalPlay(anim,action,restart);};
pose.step=(anim,dt)=>{if(anim.held){window.__actionProbe.heldTrue++;window.__actionProbe.wasHeld=true;}else{window.__actionProbe.heldFalse++;if(window.__actionProbe.wasHeld)window.__actionProbe.releaseObserved=true;window.__actionProbe.wasHeld=false;}return originalStep(anim,dt);};
'@
    $null = Eval-Page $guestPage $actionProbe

    # Emulate a phone without changing application state or opening devtools/UI.
    Set-Viewport $guestPage 390 844
    Wait-Page $guestPage 'portrait rotation hint hidden' "matchMedia('(max-width:700px) and (orientation:portrait)').matches && document.getElementById('rotate-screen').hidden"
    $portrait = Eval-Page $guestPage "JSON.stringify({inner:[innerWidth,innerHeight],promptHidden:document.getElementById('rotate-screen').hidden})" | ConvertFrom-Json
    if ($portrait.inner[0] -ne 390 -or $portrait.inner[1] -ne 844 -or -not $portrait.promptHidden) { throw "Portrait rotation prompt must stay hidden: $($portrait | ConvertTo-Json -Compress)" }

    Set-Viewport $guestPage 844 390
    Wait-Page $guestPage 'landscape arena and hidden rotation prompt' "matchMedia('(max-width:980px) and (max-height:580px)').matches && document.getElementById('rotate-screen').hidden && document.querySelector('.playfield canvas')"
    $layout = Eval-Page $guestPage @'
JSON.stringify((()=>{const field=document.querySelector('.playfield'),r=field.getBoundingClientRect(),canvases=[...field.querySelectorAll('canvas')],scores=[...document.querySelectorAll('#score')],clocks=[...document.querySelectorAll('#clock')],menu=document.getElementById('mobile-menu-open'),pad=document.getElementById('touch-pad').getBoundingClientRect(),attack=document.getElementById('touch-attack').getBoundingClientRect();return{viewport:[innerWidth,innerHeight],overflow:document.documentElement.scrollWidth>innerWidth+1||document.body.scrollWidth>innerWidth+1,ratio:r.width/r.height,canvasCount:canvases.length,canvasRatios:canvases.map(c=>c.width/c.height),canvasRectsMatch:canvases.every(c=>{const b=c.getBoundingClientRect();return Math.abs(b.width-r.width)<1&&Math.abs(b.height-r.height)<1}),scoreCount:scores.length,clockCount:clocks.length,promptHidden:document.getElementById('rotate-screen').hidden,menuVisible:menu.getClientRects().length>0,menuStyle:getComputedStyle(menu).display,leftGap:pad.left,rightGap:innerWidth-attack.right,errors:window.__e2eErrors||[]}})())
'@ | ConvertFrom-Json
    if ($layout.viewport[0] -ne 844 -or $layout.viewport[1] -ne 390 -or $layout.overflow -or [math]::Abs([double]$layout.ratio - 1.6) -gt 0.03 -or
        $layout.canvasCount -ne 3 -or @($layout.canvasRatios | Where-Object { [math]::Abs([double]$_ - 1.6) -gt 0.001 }).Count -gt 0 -or
        -not $layout.canvasRectsMatch -or $layout.scoreCount -ne 1 -or $layout.clockCount -ne 1 -or -not $layout.promptHidden -or
        [double]$layout.leftGap -lt -1 -or [double]$layout.leftGap -gt 25 -or [double]$layout.rightGap -lt -1 -or [double]$layout.rightGap -gt 25 -or
        -not (Eval-Page $guestPage "document.getElementById('mobile-menu-open').getClientRects().length>0")) {
        throw "Landscape mobile layout failed: $($layout | ConvertTo-Json -Compress -Depth 5)"
    }

    $null = Eval-Page $guestPage "document.getElementById('mobile-menu-open').click()"
    Wait-Page $guestPage 'mobile menu open' "document.body.classList.contains('mobile-menu-open') && document.getElementById('mobile-menu-open').getAttribute('aria-expanded')==='true'"
    $menuBounds = Eval-Page $guestPage "JSON.stringify((()=>{const m=document.getElementById('mobile-menu'),b=m.getBoundingClientRect();return{position:getComputedStyle(m).position,width:b.width,height:b.height,screenArea:innerWidth*innerHeight,panelArea:b.width*b.height,canvasVisible:document.querySelector('.playfield canvas').getBoundingClientRect().width>0}})())" | ConvertFrom-Json
    if ($menuBounds.position -ne 'absolute' -or $menuBounds.width -gt 300 -or $menuBounds.panelArea -gt $menuBounds.screenArea * .3 -or -not $menuBounds.canvasVisible) {
        throw "Mobile quick menu is blocking too much of the arena: $($menuBounds | ConvertTo-Json -Compress)"
    }
    $null = Eval-Page $guestPage "document.getElementById('mobile-menu-close').click()"
    Wait-Page $guestPage 'mobile menu close' "!document.body.classList.contains('mobile-menu-open') && document.getElementById('mobile-menu-open').getAttribute('aria-expanded')==='false'"

    $null = Eval-Page $guestPage "document.getElementById('touch-actions').click()"
    Wait-Page $guestPage 'touch action drawer opens' "!document.getElementById('touch-action-drawer').hidden && document.getElementById('touch-actions').getAttribute('aria-expanded')==='true'"
    $null = Eval-Page $guestPage 'document.querySelector("#touch-action-drawer [data-cat-action=purr]").click()'
    Wait-Page $guestPage 'touch action drawer purr action' "document.getElementById('touch-action-drawer').hidden && document.getElementById('touch-actions').getAttribute('aria-expanded')==='false' && window.__actionProbe.plays.includes('purr')"

    # Spy on existing HTMLAudioElements as well as newly-created ones. The game
    # preloads its source sounds during idle time, so replacing window.Audio here
    # would only see later elements and miss the actual already-loaded players.
    $fakeAudio = @'
window.__audioProbe={constructors:[],plays:[]};
HTMLMediaElement.prototype.play=function(){window.__audioProbe.plays.push(new URL(this.currentSrc||this.src,location.href).pathname);return Promise.resolve();};
'@
    $null = Eval-Page $guestPage $fakeAudio
    $repeatProbe = @'
window.__attackRepeatProbe={ticks:0};const nativeSetInterval=window.setInterval.bind(window);
window.setInterval=function(callback,delay,...args){if(Number(delay)===410)return nativeSetInterval(()=>{window.__attackRepeatProbe.ticks++;callback();},delay,...args);return nativeSetInterval(callback,delay,...args);};
'@
    $null = Eval-Page $guestPage $repeatProbe
    $attackPoint = Eval-Page $guestPage "JSON.stringify((()=>{const r=document.getElementById('touch-attack').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,width:r.width,height:r.height}})())" | ConvertFrom-Json
    if ($attackPoint.width -le 0 -or $attackPoint.height -le 0) { throw 'Touch attack button is not visible in landscape.' }
    $null = Invoke-Page $guestPage 'Input.dispatchTouchEvent' @{type='touchStart';touchPoints=@(@{x=[double]$attackPoint.x;y=[double]$attackPoint.y;id=2;radiusX=1;radiusY=1;force=1})}
    Start-Sleep -Milliseconds 1200
    $duringHold = Eval-Page $guestPage 'JSON.stringify({held:window.__actionProbe.heldTrue,plays:window.__actionProbe.plays.filter(x=>x==="paw").length,repeats:window.__attackRepeatProbe.ticks,taps:window.__audioProbe.plays.filter(x=>x.endsWith("/sounds/catcursor-live/pat.mp3")).length})' | ConvertFrom-Json
    if ($duringHold.held -le 0 -or $duringHold.repeats -lt 2) {
        $null = Invoke-Page $guestPage 'Input.dispatchTouchEvent' @{type='touchEnd';touchPoints=@()}
        throw "Held attack did not remain pressed/repeat: $($duringHold | ConvertTo-Json -Compress)"
    }
    $null = Invoke-Page $guestPage 'Input.dispatchTouchEvent' @{type='touchEnd';touchPoints=@()}
    Start-Sleep -Milliseconds 160
    $releaseBaseline = Eval-Page $guestPage 'JSON.stringify({released:window.__actionProbe.releaseObserved,repeats:window.__attackRepeatProbe.ticks,taps:window.__audioProbe.plays.filter(x=>x.endsWith("/sounds/catcursor-live/pat.mp3")).length})' | ConvertFrom-Json
    Start-Sleep -Milliseconds 600
    $afterRelease = Eval-Page $guestPage 'JSON.stringify({held:window.__actionProbe.heldTrue,repeats:window.__attackRepeatProbe.ticks,taps:window.__audioProbe.plays.filter(x=>x.endsWith("/sounds/catcursor-live/pat.mp3")).length})' | ConvertFrom-Json
    if (-not $releaseBaseline.released -or $afterRelease.repeats -ne $releaseBaseline.repeats) { throw "Held attack failed to release/stop repeating: baseline=$($releaseBaseline | ConvertTo-Json -Compress), after=$($afterRelease | ConvertTo-Json -Compress)" }

    # Exercise the actual touch meow sound path using the same media spy.
    $null = Eval-Page $guestPage "(()=>{const x=document.getElementById('style-picker');x.value='6';x.dispatchEvent(new Event('change',{bubbles:true}));return true})()"
    $null = Eval-Page $guestPage 'window.__audioProbe.plays=[]'
    $meowPoint = Eval-Page $guestPage "JSON.stringify((()=>{const r=document.getElementById('touch-meow').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,width:r.width,height:r.height}})())" | ConvertFrom-Json
    if ($meowPoint.width -le 0 -or $meowPoint.height -le 0) { throw 'Touch meow button is not visible in landscape.' }
    $null = Invoke-Page $guestPage 'Input.dispatchTouchEvent' @{type='touchStart';touchPoints=@(@{x=[double]$meowPoint.x;y=[double]$meowPoint.y;id=1;radiusX=1;radiusY=1;force=1})}
    $null = Invoke-Page $guestPage 'Input.dispatchTouchEvent' @{type='touchEnd';touchPoints=@()}
    $audio = Eval-Page $guestPage 'JSON.stringify(window.__audioProbe)' | ConvertFrom-Json
    if (-not ($audio.plays | Where-Object { $_ -match '^/sounds/catcursor-live/yip[1-3]\.mp3$' })) {
        throw "Touch meow voice sound for the selected Fox style did not play: $($audio | ConvertTo-Json -Compress)"
    }

    $fullscreenResult = 'headless denied Fullscreen API; skipped toggle assertion.'
    try {
        Click-PageElement $guestPage '#mobile-fullscreen'
        $fullscreenEntered = $false
        for ($i=0; $i -lt 12; $i++) { if (Eval-Page $guestPage 'Boolean(document.fullscreenElement)') { $fullscreenEntered=$true;break };Start-Sleep -Milliseconds 150 }
        if ($fullscreenEntered) {
            Click-PageElement $guestPage '#mobile-fullscreen'
            $fullscreenExited = $false
            for ($i=0; $i -lt 12; $i++) { if (-not (Eval-Page $guestPage 'Boolean(document.fullscreenElement)')) { $fullscreenExited=$true;break };Start-Sleep -Milliseconds 150 }
            if (-not $fullscreenExited) { throw 'Fullscreen entered but the second button tap did not exit it.' }
            $fullscreenResult = 'mobile fullscreen button entered and exited fullscreen.'
        }
    } catch {
        if ($fullscreenEntered) { throw }
        $fullscreenResult = 'headless denied Fullscreen API; skipped toggle assertion (' + $_.Exception.Message + ').'
    }

    Assert-NoPageErrors $guestPage 'Mobile browser'
    Write-Output "PASS: $BaseUrl invite create/auto-join/leave/expired-room, manifest + icons + source/web sound assets + SW precache manifest (runtime activated=$swReady), two-way online style and voice-sound relay, portrait prompt hidden/landscape (16:10), HUD/menu/action drawer/purr, joystick/attack edge gaps <=25px, held attack repeat/release, touch voice audio, canvas touch isolation, no runtime errors; $relayRecovery; $fullscreenResult"
} finally {
    foreach ($page in @($ownerPage,$guestPage)) {
        if ($page) {
            try { $page.Dispose() } catch {}
        }
    }
    foreach ($path in @($profiles.Keys)) {
        $proc = $profiles[$path]
        if (-not $proc.HasExited) { try { $proc.Kill() } catch {} }
        try { $null = $proc.WaitForExit(5000) } catch {}
        try { $proc.Dispose() } catch {}
        # A Chromium subprocess can briefly keep files locked after its parent exits.
        # Kill only Edge processes whose command line contains this generated, unique profile path.
        try {
            Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" -ErrorAction SilentlyContinue |
                Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($path,[StringComparison]::OrdinalIgnoreCase) -ge 0 } |
                ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        } catch {}
        if (Test-Path -LiteralPath $path) {
            $resolved = (Resolve-Path -LiteralPath $path).Path
            if ((Split-Path $resolved -Parent) -eq (Resolve-Path -LiteralPath $env:TEMP).Path -and
                (Split-Path $resolved -Leaf) -match '^neko-invite-[a-f0-9]{32}$') {
                try { Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue } catch {}
            }
        }
    }
}
