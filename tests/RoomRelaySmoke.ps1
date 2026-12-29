param([string]$Address = 'ws://127.0.0.1:8787/ws')
$ErrorActionPreference = 'Stop'

function New-Link {
    $client = [System.Net.WebSockets.ClientWebSocket]::new()
    $null = $client.ConnectAsync([Uri]$Address, [Threading.CancellationToken]::None).GetAwaiter().GetResult()
    return $client
}
function Send-Json($client, [string]$json) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $null = $client.SendAsync([ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, [Threading.CancellationToken]::None).GetAwaiter().GetResult()
}
function Receive-Json($client) {
    $buffer = [byte[]]::new(4096)
    $stream = [IO.MemoryStream]::new()
    do {
        $part = $client.ReceiveAsync([ArraySegment[byte]]::new($buffer), [Threading.CancellationToken]::None).GetAwaiter().GetResult()
        if ($part.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { throw 'Unexpected WebSocket close.' }
        $stream.Write($buffer, 0, $part.Count)
    } while (-not $part.EndOfMessage)
    return [Text.Encoding]::UTF8.GetString($stream.ToArray()) | ConvertFrom-Json
}

$hostLink = $null
$guestLink = $null
try {
    $hostLink = New-Link
    Send-Json $hostLink '{"type":"create"}'
    $created = Receive-Json $hostLink
    if ($created.type -ne 'created' -or -not $created.room) { throw 'Host room creation failed.' }

    $guestLink = New-Link
    $join = '{"type":"join","room":"' + $created.room + '","name":"test-cat","style":7}'
    Send-Json $guestLink $join
    $joined = Receive-Json $guestLink
    if ($joined.type -ne 'joined') { throw "Guest join failed: $($joined.message)" }
    $hostJoin = Receive-Json $hostLink
    if ($joined.type -ne 'joined' -or $hostJoin.type -ne 'join' -or $joined.id -ne $hostJoin.id -or $joined.style -ne 7 -or $hostJoin.style -ne 7) { throw 'Room join notification failed.' }

    Send-Json $guestLink '{"type":"input","dx":1,"aim":0.25,"attack":true,"side":"right","meow":true,"roll":true,"toy":"fish","toyPlay":true}'
    $input = Receive-Json $hostLink
    if ($input.type -ne 'input' -or $input.id -ne $joined.id -or $input.side -ne 'right' -or -not $input.meow -or -not $input.roll -or $input.toy -ne 'fish' -or -not $input.toyPlay) { throw 'Guest action input relay failed.' }

    Send-Json $hostLink '{"type":"state","players":[{"id":"host","x":123}]}'
    $state = Receive-Json $guestLink
    if ($state.type -ne 'state' -or $state.players[0].x -ne 123) { throw 'Host state relay failed.' }

    Send-Json $guestLink '{"type":"reset"}'
    $reset = Receive-Json $hostLink
    if ($reset.type -ne 'reset' -or $reset.id -ne $joined.id) { throw 'Guest reset request relay failed.' }
    Write-Output "PASS: room $($created.room), join, input, state and reset relay"
}
finally {
    if ($guestLink) { $guestLink.Dispose() }
    if ($hostLink) { $hostLink.Dispose() }
}
