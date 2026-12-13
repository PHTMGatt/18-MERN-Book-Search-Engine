// Builds an unsigned JWT-shaped string the client can decode (the client never verifies signatures).
const b64url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

export const fakeToken = (payload: Record<string, unknown> = {}) =>
  `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    username: 'frodo',
    email: 'frodo@example.com',
    _id: 'u1',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...payload,
  })}.fake-signature`;
