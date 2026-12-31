'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {React,renderComponent}=require('./helpers/render-web-component.cjs');
function section(){
  return renderComponent('../console/console-ui/ConsoleSection',{
    headingId:'roster-heading',title:'참가자 명단',className:'rosterSection',
  },React.createElement('input',{type:'checkbox','aria-label':'참가자 선택'}));
}

test('a console section remains a named region through the real vendor wrappers',()=>{
  const document=section();
  const region=document.querySelector('[data-workspace-section]');
  assert.equal(region.getAttribute('role'),'region');
  assert.equal(region.getAttribute('aria-labelledby'),document.querySelector('h2').id);
});

