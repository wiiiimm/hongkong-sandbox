import test from 'node:test';
import assert from 'node:assert/strict';
import {detailIsUseful, planBaseTiles} from '../view-policy.js';

test('detail must be visible, near and large enough on the canvas',()=>{
  const ok={visible:true,distance:300,pixels:24,minPixels:24,nearMetres:300};
  assert.equal(detailIsUseful(ok),true);
  for(const change of [{visible:false},{pixels:23},{distance:301},{distance:NaN}])
    assert.equal(detailIsUseful({...ok,...change}),false);
  assert.equal(detailIsUseful({...ok,distance:4000,nearMetres:Infinity}),true);
  assert.equal(detailIsUseful({...ok,resident:true,distance:375,pixels:16}),true);
  assert.equal(detailIsUseful({...ok,resident:true,distance:376}),false);
});

test('offscreen travel safety outranks visible tiles and distant offscreen tiles are dropped',()=>{
  const rows=[['behind',600,false],['safety',400,false],['edge',510,true],
    ['warm',550,true],['far',801,true]].map(([id,distance,visible])=>
      ({id,distance,visible,centreDistance:distance,resident:id==='warm'}));
  assert.deepEqual(planBaseTiles(rows,{radius:800,limit:2}),['safety','warm']);
  assert.deepEqual(planBaseTiles(rows,{radius:800,limit:24}),['safety','warm','edge']);
});
