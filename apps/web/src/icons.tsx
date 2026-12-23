/** Signs of the game's own, drawn in the colour of the text beside them. Phones show characters such as a gear or a hand as
 * coloured stickers. */
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const teeth = Array.from({ length: 8 }, (_, i) => `rotate(${i * 45} 12 12)`);

export const PauseIcon = () => <svg className="sign" viewBox="0 0 24 24" aria-hidden><rect x="7" y="5.500" width="3" height="13" rx="1" fill="currentColor" /><rect x="14" y="5.500" width="3" height="13" rx="1" fill="currentColor" /></svg>;
export const GearIcon = () => <svg className="sign" viewBox="0 0 24 24" {...line} aria-hidden><circle cx="12" cy="12" r="5.600" /><circle cx="12" cy="12" r="2" />{teeth.map(t => <path key={t} d="M12 6.400V3.700" strokeWidth="2.600" strokeLinecap="butt" transform={t} />)}</svg>;
export const HandIcon = () => <svg className="sign" viewBox="0 0 24 24" {...line} aria-hidden><path d="M8 11V5.700a1.300 1.300 0 0 1 2.600 0V10M10.600 10V4.300a1.300 1.300 0 0 1 2.600 0V10M13.200 10V5.300a1.300 1.300 0 0 1 2.600 0V12M15.800 11V8a1.300 1.300 0 0 1 2.600 0v6c0 4-2.600 6.800-6.200 6.800-2.700 0-4.300-1.300-5.500-3.600L4.300 13a1.300 1.300 0 0 1 2.300-1.300L8 13.800" /></svg>;
export const PhoneIcon = () => <svg className="sign" viewBox="0 0 24 24" {...line} aria-hidden><rect x="7" y="3" width="10" height="18" rx="2.200" /><path d="M11 18h2" /></svg>;
