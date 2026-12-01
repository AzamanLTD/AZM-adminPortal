import { Segmented } from './Segmented';
// Backward-compatible Tabs — delegates to Segmented
export function Tabs({ value, onValueChange, options, children }) {
  if (options) {
    return <Segmented value={value} onChange={onValueChange} options={options} />;
  }
  // Children-based tabs: the same track as the page kit's tabs.
  return <div className="i-tabs" role="group">{children}</div>;
}
export { Tabs as default };
