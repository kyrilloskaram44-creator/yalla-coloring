import React from 'react';

/** Lightweight stand-ins for the hosted-page components, so the app runs anywhere. */

export function FileCard({ children }: { children: React.ReactNode }) {
    return <div className="yn-card">{children}</div>;
}

export function Header({ title, fact, intro }: { title: string; fact?: string; intro?: string }) {
    return <header className="yn-head">
        <h1 className="yn-title">{title}</h1>
        {fact ? <p className="yn-fact">{fact}</p> : null}
        {intro ? <p className="yn-intro">{intro}</p> : null}
    </header>;
}

export function Group({ label, heading, children }: { label?: string; heading?: boolean; children: React.ReactNode }) {
    return <section className="yn-group">
        {label ? (heading ? <h2 className="yn-group-h">{label}</h2> : <p className="yn-group-l">{label}</p>) : null}
        {children}
    </section>;
}

export function Callout({ title, tone, children }: { title?: string; tone?: 'note' | 'warning'; children: React.ReactNode }) {
    return <aside className={tone === 'warning' ? 'yn-callout yn-warn' : 'yn-callout'}>
        {title ? <strong className="yn-callout-t">{title}</strong> : null}
        <div className="yn-callout-b">{children}</div>
    </aside>;
}

export function Closing({ children }: { children: React.ReactNode }) {
    return <footer className="yn-closing">{children}</footer>;
}
