import {
  driveDirectionWord,
  driveKindOf,
  driveTurnsClockwiseWhileRising,
  speedTurning,
  turnsClockwise,
} from './drive-direction';

/*
  What this file is for: the app stores a clockwise drive as a *negative*
  speed, and that is an arbitrary fact rather than a derivable one.

  It is easy to talk yourself into either answer. The drawing is y-up and the
  screen is y-down, so a positive angular speed is counter-clockwise in the
  model's own axes and, because the flip mirrors the picture, counter-clockwise
  on screen as well -- and the app happens to store the other direction as
  negative. Every step of that reasoning is a place to drop a sign, which is
  why the convention was settled by playing the four-bar template and watching
  four frames of the crank rather than by argument.

  Before this, eight places each spelled `speed < 0` out for themselves, and
  the transport's row for a machine whose solve is deferred had it backwards
  for a week (fixed in a7b83a8). This is the one place that says it, and this
  spec is what stops it drifting.
*/

describe('turnsClockwise', () => {
  it('reads a negative drive speed as clockwise and a positive one as counter-clockwise', () => {
    expect(turnsClockwise(-12)).toBe(true);
    expect(turnsClockwise(12)).toBe(false);
  });

  it('says the same thing about an angular velocity as about an rpm', () => {
    // `travelingForward` asks this of `inputAngularVelocities`, which is the
    // joint's rpm through pi/30 -- a different quantity, the same sign.
    const rpm = -12;
    expect(turnsClockwise((rpm * Math.PI) / 30)).toBe(turnsClockwise(rpm));
  });

  it('does not call a stopped drive clockwise', () => {
    // Zero on a joint means "follow the document's default"; `driveSpeedOf`
    // resolves it to a real signed speed before anything asks this, so the
    // only thing to pin is that zero is not silently a direction.
    expect(turnsClockwise(0)).toBe(false);
  });
});

describe('speedTurning', () => {
  it('writes clockwise as negative, from a magnitude however it is signed', () => {
    // The callers pass whatever `driveSpeedOf` answered, which already carries
    // the old direction -- so the sign on the way in must not survive.
    for (const magnitude of [12, -12]) {
      expect(speedTurning(true, magnitude)).toBe(-12);
      expect(speedTurning(false, magnitude)).toBe(12);
    }
  });

  it('round-trips against the reading', () => {
    for (const clockwise of [true, false]) {
      expect(turnsClockwise(speedTurning(clockwise, 12))).toBe(clockwise);
    }
  });
});

/*
  The words, which used to be spelled in three places and agreed in two.

  The transport said "Opening" and "Closing" of any linear drive, so a bare
  block sliding along a rail -- which has nothing to open -- was reported as
  opening it. The maintainer put it plainly: *"for a driven slider, closing and
  opening doesn't seem right since there is no concept of open or close. Maybe
  backwards, and forwards?"* The Edit panel already knew, and this is the table
  both of them read now.
*/

describe('driveKindOf', () => {
  it('calls anything that does not translate a pin', () => {
    expect(driveKindOf(false, false)).toBe('pin');
    // Sealed and rotary together cannot happen -- a cylinder's drive is its
    // seal, which is prismatic -- but the table must not be decided by the
    // second argument alone.
    expect(driveKindOf(false, true)).toBe('pin');
  });

  it('tells a cylinder from a bare block by the seal, not by the motion', () => {
    expect(driveKindOf(true, true)).toBe('cylinder');
    expect(driveKindOf(true, false)).toBe('slider');
  });
});

describe('driveDirectionWord', () => {
  it("names each kind's two directions with the pair that kind has", () => {
    const words = (['pin', 'cylinder', 'slider'] as const).map((kind) => [
      driveDirectionWord(kind, true),
      driveDirectionWord(kind, false),
    ]);
    expect(words).toEqual([
      ['Clockwise', 'Counter-clockwise'],
      ['Closing', 'Opening'],
      ['Backward', 'Forward'],
    ]);
  });
});

describe('driveTurnsClockwiseWhileRising', () => {
  it('reads a rising crank coordinate as clockwise', () => {
    // The handle's coordinate for a crank is negated so that a clockwise drive
    // runs it left to right (`drive-profile.ts`).
    expect(driveTurnsClockwiseWhileRising('pin', true)).toBe(true);
  });

  it('reads a rising linear coordinate as the positive direction', () => {
    // A ram's coordinate is its own extension, so rising is opening -- which is
    // a *positive* speed, and therefore not clockwise.
    expect(driveTurnsClockwiseWhileRising('cylinder', true)).toBe(false);
    expect(driveTurnsClockwiseWhileRising('slider', true)).toBe(false);
  });

  it('agrees with the transport that a rising ram is opening', () => {
    const kind = 'cylinder' as const;
    expect(driveDirectionWord(kind, driveTurnsClockwiseWhileRising(kind, true))).toBe('Opening');
    expect(driveDirectionWord(kind, driveTurnsClockwiseWhileRising(kind, false))).toBe('Closing');
  });

  it('agrees with the panel: a rising pin coordinate is the panel’s Clockwise', () => {
    const kind = 'pin' as const;
    expect(driveDirectionWord(kind, driveTurnsClockwiseWhileRising(kind, true))).toBe(
      driveDirectionWord(kind, turnsClockwise(-12))
    );
  });
});
