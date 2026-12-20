// Device-local hints only. The signed server enrollment is authoritative.
const prefix='nftree:invite:v1:';
const key=wallet=>prefix+(wallet||'pending');
const saved=wallet=>prefix+'signed:'+wallet;

export async function firstInvite({wallet,incoming,resolve,current}){
  if(!navigator.locks)throw Error('Open NFTree.net in a browser that supports secure wallet storage.');
  return navigator.locks.request(prefix,async()=>{
    if(!current())return null;
    const personal=wallet&&localStorage.getItem(key(wallet));
    const pending=localStorage.getItem(key());
    const choices=[...new Set([personal,pending,incoming].filter(Boolean))];
    let self=null;
    for(const code of choices){
      // Reserve before the network round trip so navigating away cannot lose the first click.
      if(!personal&&!pending&&code===incoming)localStorage.setItem(key(wallet),code);
      let invite;
      try{invite=await resolve(code)}
      catch(error){
        // A timeout is not proof that the link was invalid.
        if(!error.invalidInvite)throw error;
        for(const slot of [key(wallet),key()]){
          if(localStorage.getItem(slot)===code)localStorage.removeItem(slot);
        }
        if(code===choices.at(-1))throw error;
        continue;
      }
      if(!current())return null;
      if(wallet===invite.recipient){
        self=invite;
        for(const slot of [key(wallet),key()]){
          if(localStorage.getItem(slot)===code)localStorage.removeItem(slot);
        }
        continue;
      }
      localStorage.setItem(key(wallet),code);
      if(localStorage.getItem(key(wallet))!==code)throw Error('Unable to remember this invite.');
      if(wallet&&pending)localStorage.removeItem(key());
      return {...invite,known:!!wallet&&localStorage.getItem(saved(wallet))===code};
    }
    return self;
  });
}
export function preserved(wallet,code){
  return localStorage.getItem(key(wallet))===code;
}
export function rememberBinding(wallet,code){
  localStorage.setItem(key(wallet),code);
  localStorage.setItem(saved(wallet),code);
}
