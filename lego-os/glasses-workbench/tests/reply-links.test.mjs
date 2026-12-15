import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../static/reply-content.js';
test('Muse final response works with no citations and safe unique links',()=>{
 const {links,render}=globalThis.LegoReplyContent;
 assert.deepEqual(links('已在看板创建'),[]);
 assert.deepEqual(links('[来源](https://example.org/) https://example.org/ http://u:p@private.invalid'),[{title:'来源',url:'https://example.org/'}]);
 assert.ok(!render('<script>attack</script>').includes('<script>'));
});
