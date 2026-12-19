// Only loopback requests to the fixture HTTP handlers are allowed.
import net from 'node:net';
import {syncBuiltinESMExports} from 'node:module';
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
 const opt=Array.isArray(args[0])?args[0][0]:args[0];
 const host=typeof opt==='object'?opt?.host:args[1];
 if(!['127.0.0.1','::1','localhost'].includes(host))throw Error('Off-builder socket blocked');
 return connect.apply(this,args);
};
syncBuiltinESMExports();
