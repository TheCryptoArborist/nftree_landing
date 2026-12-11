import test from 'node:test';import assert from 'node:assert/strict';
import {sharedGallery,galleryLink} from '../public/grove-sharing.js';
const owner='0x'+'a'.repeat(64);
test('shared routes validate exact addresses and reject malformed paths',()=>{assert.equal(sharedGallery('/grove'),null);assert.equal(sharedGallery('/grove/'+owner).address,owner);assert.equal(sharedGallery('/grove/0xabc').invalid,true);assert.equal(sharedGallery('/grove/%3Cscript%3E').invalid,true);});
test('sharing includes only the wallet and supported layout',()=>{assert.equal(galleryLink(owner,'rarity'),`https://nftree.net/grove/${owner}?layout=rarity`);assert.equal(galleryLink(owner,'malicious'),`https://nftree.net/grove/${owner}`);assert.throws(()=>galleryLink('javascript:alert(1)'));});
