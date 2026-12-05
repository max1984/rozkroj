// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AlgorithmPicker } from './AlgorithmPicker';
import type { CuttingAlgorithm } from '../../types';

let algorithm: CuttingAlgorithm = 'maxrects';
const setAlgorithm = vi.fn();

vi.mock('../../store', () => ({
  useStore: (selector: (s: { algorithm: CuttingAlgorithm; setAlgorithm: typeof setAlgorithm }) => unknown) =>
    selector({ algorithm, setAlgorithm }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  algorithm = 'maxrects';
});

describe('AlgorithmPicker', () => {
  it('calls setAlgorithm with "easycut" when Easy Cut is clicked', () => {
    render(<AlgorithmPicker />);
    fireEvent.click(screen.getByText('Easy Cut'));
    expect(setAlgorithm).toHaveBeenCalledWith('easycut');
  });

  it('calls setAlgorithm with "maxrects" when Optimal is clicked', () => {
    algorithm = 'easycut';
    render(<AlgorithmPicker />);
    fireEvent.click(screen.getByText('Optimal'));
    expect(setAlgorithm).toHaveBeenCalledWith('maxrects');
  });

  it('highlights the currently selected algorithm', () => {
    const { container } = render(<AlgorithmPicker />);
    const buttons = container.querySelectorAll('button');
    const optimalBtn = Array.from(buttons).find(b => b.textContent?.includes('Optimal'))!;
    expect(optimalBtn.className).toContain('border-accent');
  });

  it('marks the active algorithm as pressed for assistive tech, and the other as not', () => {
    const { container } = render(<AlgorithmPicker />);
    const buttons = container.querySelectorAll('button');
    const optimalBtn = Array.from(buttons).find(b => b.textContent?.includes('Optimal'))!;
    const easyCutBtn = Array.from(buttons).find(b => b.textContent?.includes('Easy Cut'))!;
    expect(optimalBtn.getAttribute('aria-pressed')).toBe('true');
    expect(easyCutBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('exposes the three buttons as a single labelled group for assistive tech', () => {
    render(<AlgorithmPicker />);
    const group = screen.getByRole('group', { name: 'Cut Mode' });
    expect(group.querySelectorAll('button')).toHaveLength(3);
  });

  it('calls setAlgorithm with "guillotine" when Guillotine is clicked', () => {
    render(<AlgorithmPicker />);
    fireEvent.click(screen.getByText('Guillotine'));
    expect(setAlgorithm).toHaveBeenCalledWith('guillotine');
  });
});
