// Laptop demo: elder phone (left) + family dashboard (right).
export default function Demo() {
  return (
    <div className="flex min-h-dvh flex-col bg-stone-800 lg:h-dvh">
      <header className="flex items-center justify-between px-5 py-2 text-sm text-stone-300">
        <span><b className="text-white">Ruko, Pehle Poocho</b> · live demo</span>
        <span className="hidden sm:inline">Speak into the left phone, or use its debug box. Alerts appear on the right within 3 s.</span>
        <a href="/" className="underline">home</a>
      </header>
      <div className="flex flex-1 flex-col items-center gap-5 px-4 pb-4 lg:flex-row lg:items-stretch lg:justify-center lg:overflow-hidden">
        <div className="flex shrink-0 flex-col items-center">
          <div className="rounded-[2.6rem] bg-black p-3 shadow-2xl">
            <iframe src="/elder?debug=1" title="Elder phone" allow="microphone; autoplay" className="block rounded-[2rem] bg-saffron-50"
              style={{ width: 390, height: 'min(844px, calc(100dvh - 90px))', minHeight: 640 }} />
          </div>
          <p className="mt-2 text-xs text-stone-400">Elder's phone · /elder</p>
        </div>
        <div className="flex w-full max-w-2xl flex-1 flex-col">
          <iframe src="/family" title="Family dashboard" className="min-h-[600px] w-full flex-1 rounded-2xl bg-stone-100 shadow-2xl" />
          <p className="mt-2 text-center text-xs text-stone-400">Family member's phone · /family</p>
        </div>
      </div>
    </div>
  );
}
