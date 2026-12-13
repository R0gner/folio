import { expect, test } from 'vitest';
import { clusterEvents, nearestCluster } from '@/lib/chartEvents';

test('clusterEvents: indices within a pixel form one spot', () => {
  // 0.25 px per index: four indices share a pixel.
  expect(clusterEvents([2, 4, 5, 9, 30], 0.25)).toEqual([
    { from: 2, to: 5 },
    { from: 9, to: 9 },
    { from: 30, to: 30 },
  ]);
  expect(clusterEvents([2, 3], 2)).toEqual([
    { from: 2, to: 2 },
    { from: 3, to: 3 },
  ]);
  expect(clusterEvents([], 1)).toEqual([]);
  // Daily bookings never chain into one long spot.
  expect(clusterEvents([0, 1, 2, 3, 4, 5, 6, 7, 8], 0.25)).toEqual([
    { from: 0, to: 3 },
    { from: 4, to: 7 },
    { from: 8, to: 8 },
  ]);
});

test('nearestCluster: snaps within reach, prefers the closer spot', () => {
  const clusters = [
    { from: 2, to: 5 },
    { from: 20, to: 20 },
  ];
  expect(nearestCluster(clusters, 4, 3)).toEqual({ from: 2, to: 5 });
  expect(nearestCluster(clusters, 7.5, 3)).toEqual({ from: 2, to: 5 });
  expect(nearestCluster(clusters, 17.5, 3)).toEqual({ from: 20, to: 20 });
  expect(nearestCluster(clusters, 12, 3)).toBeNull();
  expect(nearestCluster(clusters, 0, 1)).toBeNull();
  expect(nearestCluster(clusters, 25, 5)).toEqual({ from: 20, to: 20 });
  expect(nearestCluster([], 1, 10)).toBeNull();
});

