import {it,expect} from 'vitest'
import {initialLibraryPlayer} from '../../resources/js/features/video/librarySelection'
const context={players:[{id:'first'},{id:'selected'}]}
it('locks the review gallery and upload to the selected roster player',()=>{
 expect(initialLibraryPlayer(context,'selected')).toEqual({filter:'selected',upload:'selected'})
})
it('does not silently upload to another player when access is missing',()=>{
 expect(()=>initialLibraryPlayer(context,'removed')).toThrow('not available')
})
it('preserves the standalone all-player gallery and handles empty rosters',()=>{
 expect(initialLibraryPlayer(context)).toEqual({filter:'',upload:'first'})
 expect(initialLibraryPlayer({players:[]})).toEqual({filter:'',upload:''})
})
