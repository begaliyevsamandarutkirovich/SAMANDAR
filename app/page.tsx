const platforms = [
  { name: "Telegram", detail: "MTProto ulanishi va shaxsiy akkaunt avtomatizatsiyasi", state: "Tayyorlanmoqda" },
  { name: "Instagram", detail: "Kontent va xabarlar uchun avtomatlashtirish", state: "Rejada" },
  { name: "YouTube", detail: "Kanal jarayonlari va kontent ish oqimlari", state: "Rejada" },
  { name: "Boshqa xizmatlar", detail: "Kengaytiriladigan integratsiyalar", state: "Rejada" },
];

export default function Home() {
  return (
    <main className="shell">
      <header className="topbar"><a className="brand" href="/">SA<span>✦</span>ME</a><span className="top-label">AI AUTOMATION WORKSPACE</span></header>
      <section className="hero">
        <p className="eyebrow">SAMANDAR’S AI EMPIRE</p>
        <h1>Barcha platformalar.<br/><span>Bitta AI markaz.</span></h1>
        <p className="intro">Turli xizmatlardagi takroriy vazifalarni tabiiy tilda yozing. AI qoidalarni ish oqimlariga aylantirish uchun yagona boshqaruv maydoni.</p>
        <div className="actions"><a className="primary" href="#platforms">Platformalarni ko‘rish <span>↗</span></a><span className="status"><i/> Platforma ishlab chiqilmoqda</span></div>
      </section>
      <section id="platforms" className="section"><div className="section-head"><div><p className="eyebrow">INTEGRATSIYALAR</p><h2>Xizmatlar markazi</h2></div><span className="counter">04 MODUL</span></div>
        <div className="grid">{platforms.map((p, i) => <article className="platform" key={p.name}><div className="platform-top"><span className="number">0{i+1}</span><span className="arrow">↗</span></div><h3>{p.name}</h3><p>{p.detail}</p><span className="pill">{p.state}</span></article>)}</div>
      </section>
      <footer><span>SAMANDAR’S AI EMPIRE</span><span>Secure by design · Modular by default</span></footer>
    </main>
  );
}
