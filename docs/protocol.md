# Architecture and wire format

```mermaid
sequenceDiagram
    participant A as Sender
    participant H as Relay host
    participant B as Recipient
    A->>H: offer
    H->>B: offer
    B->>H: accept
    H->>A: accept
    loop Until declared size
        A->>H: binary chunk
        H->>B: binary chunk
        B->>H: ack
        H->>A: ack or done
    end
    H->>B: done
```

The desktop entry point starts RelayHost in-process. The console entry point prints join links. Both serve embedded HTML, CSS, JS and SVG over HTTP. The default listener binds all IPv4 interfaces on TCP 5278. The local flag binds loopback only.

## GET /socket

Upgrade using a WebSocket with the matching HTTP Origin. Send UTF-8 JSON control messages. The first message must arrive within eight seconds.

| Direction | Example or meaning |
| --- | --- |
| Client → server | `{"key":"<fragment without #>","name":"Phone 1234"}` |
| Server → client | `{"type":"peers","self":"a","list":[{"id":"a","name":"Phone 1234"}]}` or `denied` |
| Sender → server | `{"type":"offer","to":"b","name":"photo.jpg","size":12003,"text":false}` |
| Server → recipient | Same offer with the sender's display name in `from` instead of `to` |
| Recipient → server | `{"type":"accept"}` or `{"type":"cancel"}` |
| Sender → server → recipient | Binary message of 1–65536 bytes, including for UTF-8 notes |
| Recipient → server | `{"type":"ack"}` after buffering each message |
| Server → client | `accept`, `ack`, `done`, `cancel` or `busy` in the JSON type field |

Sizes are bytes. Empty files complete at acceptance. The host reserves both participants during an offer. Either side can cancel. Disconnecting releases both reservations. Slow consumers have a bounded message queue. The host sees all content in transit. Invitation links are sensitive, including those printed in the console.
