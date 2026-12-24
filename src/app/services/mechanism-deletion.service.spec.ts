import { TestBed } from '@angular/core/testing';
import { TEMPLATE_LINKAGES } from '../component/MODALS/templates/template-linkages';
import { MechanismDeletionService } from './mechanism-deletion.service';
import { MechanismService } from './mechanism.service';
import { NotificationService } from './notification.service';
import { SaveHistoryService } from './save-history.service';
import { UrlProcessorService } from './url-processor.service';

/** The offer to take a deleted mechanism back, against the real history (#450). */
describe('MechanismDeletionService', () => {
  function load(payload: string) {
    TestBed.configureTestingModule({});
    const mechanism = TestBed.inject(MechanismService);
    const history = TestBed.inject(SaveHistoryService);
    const notifications = TestBed.inject(NotificationService);
    TestBed.inject(UrlProcessorService).updateFromURL(payload, false, true, false);
    // Loading writes no entry of its own, so the drawing is saved to be landed on.
    mechanism.save();
    const offers = () => notifications.live.filter((one) => one.id === 'mechanism.deleted');
    return {
      mechanism,
      history,
      notifications,
      offers,
      deletion: TestBed.inject(MechanismDeletionService),
      ids: () => mechanism.joints.map((joint) => joint.id).sort(),
    };
  }

  afterEach(() => TestBed.inject(NotificationService).dismissAll());

  it('names what went, and puts all of it back in one press of Undo', () => {
    const { mechanism, notifications, offers, deletion, ids } = load(TEMPLATE_LINKAGES['4-Bar']);
    const before = ids();
    const links = mechanism.links.length;

    deletion.delete(0);
    expect(mechanism.joints).toHaveLength(0);
    expect(mechanism.links).toHaveLength(0);
    const [offer] = offers();
    expect(offer.text).toBe(`Deleted Mechanism 1 and its ${before.length} joints.`);
    expect(offer.persistent).toBe(false);
    expect(offer.actions.map((one) => one.label)).toEqual(['Undo']);

    notifications.act(offer, offer.actions[0]);
    expect(ids()).toEqual(before);
    expect(mechanism.links).toHaveLength(links);
    expect(offers()).toHaveLength(0);
  });

  it('says so for each of two deleted in a row, and takes back the newer', () => {
    const { mechanism, notifications, offers, deletion, ids } = load(
      TEMPLATE_LINKAGES['Straight_Line_Pair']
    );
    expect(mechanism.partitions).toHaveLength(2);
    deletion.delete(0);
    const afterFirst = ids();
    const firstText = offers()[0].text;
    deletion.delete(0);

    expect(offers()).toHaveLength(1);
    expect(offers()[0].text).not.toBe(firstText);
    notifications.act(offers()[0], offers()[0].actions[0]);
    expect(ids()).toEqual(afterFirst);
  });

  it('withdraws the offer once another edit is the newest', () => {
    const { mechanism, offers, deletion } = load(TEMPLATE_LINKAGES['4-Bar']);
    deletion.delete(0);
    expect(offers()).toHaveLength(1);
    mechanism.save();
    expect(offers()).toHaveLength(0);
  });

  it('withdraws the offer when Undo is pressed somewhere else', () => {
    const { history, offers, deletion } = load(TEMPLATE_LINKAGES['4-Bar']);
    deletion.delete(0);
    history.undo();
    expect(offers()).toHaveLength(0);
  });

  /** A press already under way when the offer is withdrawn still holds its callback. */
  describe('a callback kept from an offer that is over', () => {
    function deleteAndKeep() {
      const setup = load(TEMPLATE_LINKAGES['Straight_Line_Pair']);
      setup.deletion.delete(0);
      const [offer] = setup.offers();
      const [action] = offer.actions;
      /** Both ways in: through the message, and the bare callback. */
      const pressLate = () => {
        const entry = setup.history.currentEntry();
        const drawn = setup.ids();
        setup.notifications.act(offer, action);
        action.run();
        expect(setup.history.currentEntry()).toBe(entry);
        expect(setup.ids()).toEqual(drawn);
      };
      return { ...setup, pressLate };
    }

    it('does not take back a newer edit', () => {
      const { mechanism, ids, pressLate } = deleteAndKeep();
      const deleted = ids();
      mechanism.joints.push(mechanism.createRevJoint('50', '50'));
      mechanism.save();
      expect(ids()).not.toEqual(deleted);
      pressLate();
    });

    it('does nothing after the delete is undone, or undone and redone', () => {
      const { history, ids, pressLate } = deleteAndKeep();
      const deleted = ids();
      history.undo();
      expect(ids()).not.toEqual(deleted);
      pressLate();
      history.redo();
      expect(ids()).toEqual(deleted);
      pressLate();
    });

    it('does not take back a second mechanism deleted after it', () => {
      const { mechanism, deletion, offers, pressLate } = deleteAndKeep();
      deletion.delete(0);
      expect(mechanism.joints).toHaveLength(0);
      pressLate();
      // The second delete's own offer is untouched by the late press.
      expect(offers()).toHaveLength(1);
    });
  });

  it('refuses while something plays, as every other Undo does', () => {
    const { mechanism, notifications, offers, deletion, ids } = load(
      TEMPLATE_LINKAGES['Straight_Line_Pair']
    );
    deletion.delete(0);
    const after = ids();
    mechanism.toggleMechanismPlaying(0);
    const [offer] = offers();
    notifications.act(offer, offer.actions[0]);
    expect(ids()).toEqual(after);
    expect(notifications.live.some((one) => one.id === 'mechanism.undo-refused')).toBe(true);
    mechanism.toggleMechanismPlaying(0);
  });

  it('says nothing where there is no mechanism to delete', () => {
    const { offers, deletion } = load(TEMPLATE_LINKAGES['4-Bar']);
    deletion.delete(-1);
    expect(offers()).toHaveLength(0);
  });
});
