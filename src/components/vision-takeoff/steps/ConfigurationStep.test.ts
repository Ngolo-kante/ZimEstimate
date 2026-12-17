import { Children, isValidElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, SCOPE_INFO, type ProjectScope, type VisionConfig } from '@/lib/vision/types';
import { optionalExtrasFor } from '@/hooks/useVisionTakeoff';
import ConfigurationStep from './ConfigurationStep';
import { planScopeForSave } from './BOQResultsStep';

// Exercise the step's actual button props and callbacks in the Node test environment.
type Control = {
  children?: ReactNode;
  'aria-pressed'?: boolean;
  'aria-describedby'?: string;
  disabled?: boolean;
  id?: string;
  href?: string;
  checked?: boolean;
  onClick?: () => void;
  onChange?: () => void;
};

function configuration(initial = DEFAULT_CONFIG) {
  let config = initial;
  const confirm = vi.fn();
  const extras = optionalExtrasFor([{
    id: 'room', name: 'Room', dimensions: { width: 10, length: 12 }, area: 120,
    position: { x: 0, y: 0, width: 100, height: 120 }, wallType: 'external', isEdited: false,
  }], [], { ...DEFAULT_CONFIG, scope: 'exterior' });
  const toggleExtra = vi.fn();
  function render() {
    const tree = ConfigurationStep({
      config, groundFloorAreaM2: 120, extras, onToggleExtra: toggleExtra,
      onConfirm: confirm, onBack: vi.fn(),
      onUpdate: (patch) => { config = { ...config, ...patch }; },
    });
    const stages = new Map<string, Control>();
    const controls: Control[] = [];
    function visit(node: ReactNode) {
      Children.forEach(node, (child) => {
        if (!isValidElement<Control>(child)) return;
        if (child.type === 'button' && child.key && child.key in SCOPE_INFO) stages.set(child.key, child.props);
        controls.push(child.props);
        visit(child.props.children);
      });
    }
    visit(tree);
    return {
      controls,
      generate: controls.find((control) => control.onClick === confirm)!,
      pressed: [...stages].filter(([, props]) => props['aria-pressed']).map(([id]) => id),
      click(stage: ProjectScope) {
        const button = stages.get(stage)!;
        expect(button.disabled).toBeFalsy();
        expect(typeof button['aria-pressed']).toBe('boolean');
        button.onClick!();
      },
    };
  }
  return { render, toggleExtra, config: () => config };
}

describe('reviewed plan scope', () => {
  it('switches from Full House, adds and removes a stage, keeps the last and restores Full House', () => {
    const { render, config } = configuration();
    expect(render().pressed).toEqual(['full_house']);
    expect(render().generate.disabled).toBe(false);
    render().click('roofing');
    expect(render().pressed).toEqual(['roofing']);
    expect(planScopeForSave(config())).toEqual({ scope: 'roofing', selected_stages: ['roofing'] });
    render().click('services');
    expect(render().pressed).toEqual(['roofing', 'services']);
    expect(planScopeForSave(config())).toEqual({ scope: 'entire_house', selected_stages: ['roofing', 'services'] });
    render().click('services');
    expect(render().pressed).toEqual(['roofing']);
    render().click('roofing');
    expect(render().pressed).toEqual(['roofing']);
    render().click('full_house');
    expect(render().pressed).toEqual(['full_house']);
    expect(planScopeForSave(config())).toEqual({ scope: 'entire_house', selected_stages: null });
  });

  it('saves Services alone after direct selection and after removing Roofing', () => {
    const { render, config } = configuration();
    render().click('services');
    const expected = { scope: 'entire_house', selected_stages: ['services'] };
    expect(planScopeForSave(config())).toEqual(expected);
    render().click('roofing');
    render().click('roofing');
    expect(planScopeForSave(config())).toEqual(expected);
  });

  it('blocks empty External Work and points to the choices without ticking either', () => {
    const { render, config, toggleExtra } = configuration();
    render().click('exterior');
    const { generate, controls } = render();
    expect(generate.disabled).toBe(true);
    expect(generate['aria-describedby']).toBe('exterior-required');
    expect(controls.some((props) => props.href === '#extra-boundary')).toBe(true);
    expect(controls.some((props) => props.href === '#vision-scope-selection')).toBe(true);
    expect(toggleExtra).not.toHaveBeenCalled();
    expect(config().includeExtras).toEqual([]);
    for (const id of ['boundary', 'paving']) {
      const checkbox = controls.find((props) => props.id === 'extra-' + id)!;
      expect(checkbox.checked).toBe(false);
      checkbox.onChange!();
      expect(toggleExtra).toHaveBeenCalledWith(id);
      const chosen = configuration({ ...config(), includeExtras: [id] }).render();
      expect(chosen.generate.disabled).toBe(false);
    }
    render().click('full_house');
    expect(render().generate.disabled).toBe(false);
  });

  it('requires exterior work even alongside another stage with its own extras', () => {
    const initial: VisionConfig = { ...DEFAULT_CONFIG, scope: ['services', 'exterior'], includeExtras: ['bath'] };
    const { render } = configuration(initial);
    expect(render().generate.disabled).toBe(true);
    render().click('exterior');
    expect(render().generate.disabled).toBe(false);
  });
});
