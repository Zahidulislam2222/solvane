import { Security } from '../features/account/security'
import { Page, teamMeta } from './kit'

export const meta = () => teamMeta('My sign-in')
export default function Me() { return <Page title="My sign-in"><Security /></Page> }
