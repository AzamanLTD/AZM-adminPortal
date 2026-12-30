import { ForgeLayout } from '@/components/forge/ForgeLayout';
import ProofBox from '@/components/system/ProofBox';

// Keep the confirmation host in the same chunk as the actions that need it.
export default function SignedInDesk({ renderPage }) {
  return <><ForgeLayout renderPage={renderPage} /><ProofBox /></>;
}
