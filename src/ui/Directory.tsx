import { useLayoutEffect, useRef, useState } from 'react'
import { CONTINENTS, WORLD_COUNTRIES, getCountryMeta } from '../data/countries'
import type { Radio } from '../hooks/useRadio'
import type { Station } from '../types'
import { formatFreq } from './OnAirCard'

export type Page = 'Stations' | 'Countries'
interface Props {
  radio: Radio
  page: Page
  onPage: (page: Page | null) => void
  tuned: Station | null
}

export function Directory({ radio, page, onPage, tuned }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [filter, setFilter] = useState('')
  const [region, setRegion] = useState('')
  const [error, setError] = useState('')
  const countries = page === 'Countries'
  const country = getCountryMeta(radio.country)
  const q = filter.trim().toLowerCase()
  const options = countries
    ? WORLD_COUNTRIES.filter(
        (c) =>
          (!region || c.continent === region) &&
          (c.name.toLowerCase().includes(q) ||
            c.code.toLowerCase() === q ||
            c.continent.toLowerCase().includes(q)),
      )
    : []
  const stations = radio.stations.filter((s) =>
    [s.name, s.freq, s.band, s.city, s.genre].join(' ').toLowerCase().includes(q),
  )
  // Layout effect: close() must run while the dialog is still attached, so focus returns to the opener.
  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  function change(page: Page) {
    setFilter('')
    setRegion('')
    setError('')
    onPage(page)
  }
  async function select(code: string) {
    setError('')
    const ready = await radio.setCountry(code)
    if (!modal.current?.open) return
    if (ready) change('Stations')
    else setError('Could not load stations. Try again or choose another country.')
  }
  function play(station: Station) {
    radio.tuneTo(station)
    if (!radio.power) radio.togglePower()
    onPage(null)
  }
  return (
    <dialog
      className="directory"
      ref={modal}
      aria-label="Radio directory"
      onCancel={() => onPage(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onPage(null)
      }}
    >
      <div className="directory-body">
        <header>
          <button aria-pressed={countries} onClick={() => change('Countries')}>
            Countries
          </button>
          <button aria-pressed={!countries} onClick={() => change('Stations')}>
            Stations
          </button>
          <button className="close" aria-label="Close" onClick={() => onPage(null)}>
            ×
          </button>
        </header>
        <div className="search-row">
          <input
            type="search"
            key={page}
            placeholder={countries ? 'Search countries…' : 'Search stations…'}
            aria-label={countries ? 'Search countries' : 'Search stations'}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {countries ? (
            <select value={region} aria-label="Continent" onChange={(e) => setRegion(e.target.value)}>
              <option value="">All regions</option>
              {CONTINENTS.map((continent) => (
                <option key={continent}>{continent}</option>
              ))}
            </select>
          ) : (
            <button onClick={() => change('Countries')} title="Change country">
              {country.flag} {country.name} ▾
            </button>
          )}
        </div>
        <div className="directory-list" key={page + q + region}>
          {radio.loadingCountry ? (
            <p role="status">Loading {getCountryMeta(radio.loadingCountry).name}…</p>
          ) : (
            <>
              {error && <p role="alert">{error}</p>}
              {countries
                ? options.map((c) => (
                    <button
                      key={c.code}
                      aria-current={c.code === country.code}
                      onClick={() => select(c.code)}
                    >
                      <span>{c.flag}</span>
                      <strong>{c.name}</strong>
                      <small>{c.continent}</small>
                    </button>
                  ))
                : (['FM', 'AM'] as const).map((band) => {
                    const list = stations.filter((s) => s.band === band)
                    if (!list.length) return null
                    return (
                      <section key={band}>
                        <h3>{band === 'AM' ? 'AM · Internet stations' : 'FM'}</h3>
                        {list.map((s) => (
                          <button key={s.id} aria-current={tuned?.id === s.id} onClick={() => play(s)}>
                            <span>{formatFreq(s.band, s.freq)}</span>
                            <strong>
                              {s.name}
                              <small>{[s.city, s.genre].filter(Boolean).join(' · ')}</small>
                            </strong>
                            <span aria-hidden="true">{tuned?.id === s.id ? '●' : '›'}</span>
                          </button>
                        ))}
                      </section>
                    )
                  })}
              {!(countries ? options : stations).length && (
                <p>{!countries && radio.countryError ? radio.countryError : 'No matches found.'}</p>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
