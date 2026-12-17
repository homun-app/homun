import { describe, expect, it } from 'vitest'
import { arrowKey, selectionHint, suggestions, suggestionState } from '../autocomplete'
import { browserActionRisk } from '../browser-guard'

const state = {index:0,key:'city',labels:['North Station','North Park'],active:true,selected:false}
describe('autocomplete', () => {
  it('uses the live menu to exclude unrelated options, including on long pages', () => {
    const page = 'irrelevant '.repeat(3000)+'\n- option "North County" [ref=f1e4]\n- generic [ref=f2e23] [cursor=pointer]: North Station\n- listitem "North Park" [ref=f2e24]'
    const options = suggestions(page,state,'North')
    expect(options).toEqual([{ref:'f2e23',label:'North Station'},{ref:'f2e24',label:'North Park'}])
    expect(selectionHint(options)).toContain('f2e23')
  })
  it('maps nested text to the clickable parent and avoids disabled rows', () => {
    const snap = '- generic [ref=f43] [cursor=pointer]:\n  - text: North\n  - text: Park'
    expect(suggestions(snap,state,'Nor')).toEqual([{ref:'f43',label:'North Park'}])
  })
  it('does not guess between duplicates or disabled options', () => {
    expect(suggestions('- option "North Station" [ref=a]\n- option "North Station" [ref=b]\n- option "North Park" [disabled] [ref=c]',state,'North')).toEqual([])
    expect(suggestions('- option "Another place" [ref=e1]',null,'North')).toEqual([])
    expect(suggestions('- option "North Park" [ref=e9]',null,'North')).toHaveLength(1)
    expect(suggestions('- button "North Park" [ref=e9]',null,'North')).toHaveLength(0)
  })
  it('rejects malformed probe data and never authorizes a submission', () => {
    expect(suggestionState({...state,labels:[{}]})).toBeNull()
    expect(suggestionState({...state,selected:'true'})).toBeNull()
    expect(suggestionState(state)).toEqual(state)
    expect(arrowKey('Down')).toBe('ArrowDown')
    expect(arrowKey('ArrowDown')).toBe('ArrowDown')
    for (const key of ['Enter','Return','NumpadEnter','Control+Enter']) {
      expect(browserActionRisk('browser_press_key',{key},null).kind).toBe('ask')
    }
    expect(browserActionRisk('browser_click',{ref:'r'}, {role:'option',name:'Paga ora',text:''}).kind).toBe('ask')
  })
})
