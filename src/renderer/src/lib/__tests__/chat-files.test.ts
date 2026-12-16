import { expect, it } from 'vitest'
import type { GroupMessageInfo, LibraryItemInfo } from '../../../../shared/types'
import type { Attachment } from '../../../../shared/attachments'
import { conversationFiles, libraryFilesForChat } from '../chat-files'

function message(id: number, files: Attachment[]): GroupMessageInfo {
  return {
    id, groupId: 1, createdAt: id, authorKind: 'user', authorId: null, authorName: 'user', text: '',
    replyTo: null, summary: false, packet: { files, name: 'Lia', status: 'answered' }
  }
}

const item: LibraryItemInfo = {
  id: 'terms', title: 'Terms', currentVersion: 4, authorAgentId: 'lia', kind: 'document',
  updatedAt: 4, createdAt: 1, tainted: false, pinned: false
}

it('keeps homonyms distinct and points reuse back to the original message', () => {
  const csv = { name: 'stock.csv', size: 12 }
  const files = conversationFiles([
    message(1, [csv]), message(2, [csv]), message(3, [{ ...csv, source: {root:1,index:0} }])
  ], [])
  expect(files.map(f=>f.message)).toEqual([2,1])
})

it('offers the current version separately without upgrading a pinned attachment or restoring a removed source', () => {
  const sent = message(3, [{ name: 'Terms.md',size:10,library:{id:'terms',version:3,digest:'abc'} }])
  const files = conversationFiles([sent], [item])
  expect(files[0]).toMatchObject({version:3,source:{root:3,index:0},latest:{currentVersion:4}})
  const library = libraryFilesForChat(files,[item],new Map([['lia','Lia']]),'Bot')
  expect(library).toMatchObject([{version:4,previous:{version:3},author:'Lia'}])
  expect(libraryFilesForChat(files,[],new Map(),'Bot')).toEqual([])
})

it('includes bot documents and ignores malformed or unrelated artifact payloads', () => {
  const artifact = {...message(5,[]),authorKind:'artifact' as const,authorName:'Lia'}
  const files = conversationFiles([{...artifact,text:'{'},{...artifact,text:JSON.stringify(item)}],[item])
  expect(files).toMatchObject([{author:'Lia',mine:false,version:4}])
})
