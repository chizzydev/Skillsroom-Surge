export function safeErrorContext(error:unknown){
  const value=error as {name?:unknown;code?:unknown;stack?:unknown}|null;
  return {
    type:typeof value?.name==="string"?value.name:"Error",
    code:typeof value?.code==="string"&&/^[A-Za-z0-9_]{1,64}$/.test(value.code)?value.code:undefined,
    stack:typeof value?.stack==="string"?value.stack.split("\n").slice(1,5).join("\n"):undefined,
  };
}
