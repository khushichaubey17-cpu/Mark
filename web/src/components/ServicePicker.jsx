import React from 'react';
import SearchPicker from './SearchPicker.jsx';

export default function ServicePicker({
  value,
  onChange,
  groups = [],
  options,
}) {
  const all = groups.flatMap((g) => g.services);
  const toggle = (services, checked) =>
    onChange(
      checked
        ? [...new Set([...value, ...services])].slice(0, 128)
        : value.filter((v) => !services.includes(v)),
    );
  return (
    <div className="ws-field">
      <SearchPicker
        label="Services and tasks"
        value={value}
        onChange={onChange}
        options={options}
        limit={128}
        placeholder="Search a digital service or add your own…"
        hint="Empty means any relevant digital service. Select a group to include all its tasks, then refine below."
      />
      <div className="ws-actions">
        <button
          type="button"
          className="btn sm"
          onClick={() => toggle(all, true)}
        >
          Select all digital services
        </button>
        <button type="button" className="btn sm" onClick={() => onChange([])}>
          Clear selections (any service)
        </button>
      </div>
      <details>
        <summary>Choose service groups and tasks</summary>
        <div className="ws-service-groups">
          {groups.map((group) => {
            const count = group.services.filter((s) =>
              value.includes(s),
            ).length;
            return (
              <div key={group.label}>
                <label className="ws-toggle">
                  <input
                    type="checkbox"
                    checked={count === group.services.length}
                    ref={(node) => {
                      if (node)
                        node.indeterminate =
                          count > 0 && count < group.services.length;
                    }}
                    onChange={(e) => toggle(group.services, e.target.checked)}
                  />
                  {group.label} � {count}/{group.services.length}
                </label>
                <details>
                  <summary>Choose individual tasks</summary>
                  {group.services.map((service) => (
                    <label className="ws-toggle" key={service}>
                      <input
                        type="checkbox"
                        checked={value.includes(service)}
                        onChange={(e) => toggle([service], e.target.checked)}
                      />
                      {service}
                    </label>
                  ))}
                </details>
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}
