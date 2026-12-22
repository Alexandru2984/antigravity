'use client';

import { Socket } from 'phoenix';
import { useEffect, useRef } from 'react';
import { accessToken, useSession } from './session';

type Service = 'chat' | 'notifications';
type Handlers = Record<string, (payload: never) => void>;

const sockets = new Map<string, Socket>();

function socketFor(service: Service, userId: string): Socket {
  const key = `${service}:${userId}`;
  let socket = sockets.get(key);
  if (!socket) {
    let token = '';
    const opened = new Socket(`/ws/${service}`, { authToken: () => token } as object);
    const renew = async () => {
      token = (await accessToken()) ?? '';
    };
    // The server hangs up when a token expires; the next attempt needs a new one.
    opened.onClose(() => void renew());
    void renew().then(() => opened.connect());
    sockets.set(key, opened);
    socket = opened;
  }
  return socket;
}

/** Joins a channel while the component is mounted. Returns a way to push events. */
export function useChannel(service: Service, topic: string | null, handlers: Handlers) {
  const { user } = useSession();
  const userId = user?.id;
  const latest = useRef(handlers);
  const push = useRef<(event: string) => void>(() => undefined);
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    if (!userId || !topic) return;
    const channel = socketFor(service, userId).channel(topic);
    for (const event of Object.keys(latest.current)) {
      channel.on(event, (payload) => latest.current[event]?.(payload as never));
    }
    channel.join();
    push.current = (event) => channel.push(event, {});
    return () => {
      push.current = () => undefined;
      channel.leave();
    };
  }, [service, topic, userId]);

  return push;
}

export function closeSockets() {
  sockets.forEach((socket) => socket.disconnect());
  sockets.clear();
}
