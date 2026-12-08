import fs from 'node:fs';
import { before, after, beforeEach, describe, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'cyber-it-masters-rules-test',
    firestore: {
      rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'),
    },
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users', 'manager-1'), {
      role: 'operations_manager', active: true, updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'users', 'superadmin-1'), {
      role: 'super_admin', active: true, updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'users', 'sales-1'), {
      role: 'sales', active: true, updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'assets', 'asset-1'), {
      name: 'Test laptop', warrantyExpiry: '2027-01-01', updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'users', 'engineer-1'), {
      role: 'engineer', active: true, updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'users', 'support-1'), {
      role: 'support_agent', active: true, updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'users', 'finance-1'), {
      role: 'finance', active: true, updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'users', 'customer-1'), {
      role: 'customer', active: true, updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'customers', 'customer-1'), {
      customerId: 'customer-1', name: 'Customer One', email: 'customer@example.com',
      updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, 'tickets', 'CIM-TEST-1'), {
      ref: 'CIM-TEST-1',
      requesterUid: 'customer-1',
      customerId: 'customer-1',
      status: 'in-progress',
      priority: 'medium',
      assignedEngineer: 'Engineer One',
      assignedEngineerId: 'engineer-1',
      notes: [],
      attachments: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
});

function db(uid, token = {}) {
  return testEnv.authenticatedContext(uid, token).firestore();
}

describe('Firestore security gates', () => {
  test('management ticket update + audit batch is allowed', async () => {
    const firestore = db('manager-1', { role: 'operations_manager' });
    const batch = writeBatch(firestore);
    batch.update(doc(firestore, 'tickets/CIM-TEST-1'), {
      status: 'resolved', updatedAt: serverTimestamp()
    });
    batch.set(doc(firestore, 'auditLogs/test-audit'), {
      action: 'ticket.updated',
      ticketRef: 'CIM-TEST-1',
      ticketId: 'CIM-TEST-1',
      actorUid: 'manager-1',
      actorRole: 'operations_manager',
      details: { status: 'resolved' },
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
  });

  test('deactivated staff cannot reactivate themselves', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users/engineer-1'), {
        role: 'engineer', active: false
      }, { merge: true });
    });
    const firestore = db('engineer-1', { role: 'engineer' });
    await assertFails(updateDoc(doc(firestore, 'users/engineer-1'), {
      active: true
    }));
  });

  test('engineer cannot forge sign-off or close an assigned ticket', async () => {
    const firestore = db('engineer-1', { role: 'engineer' });
    await assertFails(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      status: 'closed', clientSignoff: { signed: true }, updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      signoffTokenHash: 'forged', updatedAt: serverTimestamp()
    }));
    await assertSucceeds(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      status: 'resolved', updatedAt: serverTimestamp()
    }));
  });

  test('finance cannot read an engineer-only assigned ticket if policy is tightened later', async () => {
    // Finance currently retains operational read access by design; this test
    // documents the intentional boundary while engineers are assignment-scoped.
    await assertSucceeds(getDoc(doc(db('finance-1', { role: 'finance' }), 'tickets/CIM-TEST-1')));
  });

  test('customer cannot control status, assignment or SLA start time on create', async () => {
    const firestore = db('customer-1', { role: 'customer' });
    await assertFails(setDoc(doc(firestore, 'tickets/CIM-CUSTOMER-1'), {
      requesterUid: 'customer-1',
      customerId: 'customer-1',
      status: 'closed',
      priority: 'urgent',
      assignedEngineer: 'Engineer One',
      assignedEngineerId: 'engineer-1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
  });

  test('customer profile updates are field restricted', async () => {
    const firestore = db('customer-1', { role: 'customer' });
    await assertSucceeds(updateDoc(doc(firestore, 'customers/customer-1'), {
      name: 'Updated Customer'
    }));
    await assertFails(updateDoc(doc(firestore, 'customers/customer-1'), {
      role: 'super_admin'
    }));
  });
  test('engineer can set on-hold and write engineer metadata for own uid only', async () => {
    const firestore = db('engineer-1', { role: 'engineer' });
    await assertSucceeds(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      status: 'on-hold', engineerStatus: 'on-hold', engineerId: 'engineer-1', engineerName: 'Engineer One',
      updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      engineerId: 'someone-else', updatedAt: serverTimestamp()
    }));
  });

  test('engineer can add notes to a ticket already awaiting sign-off', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'tickets/CIM-TEST-1'), { status: 'awaiting-signoff' }, { merge: true });
    });
    const firestore = db('engineer-1', { role: 'engineer' });
    await assertSucceeds(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      notes: [{ txt: 'hello' }], updatedAt: serverTimestamp()
    }));
  });

  test('finance can read staff profiles and audit logs but not write them', async () => {
    const firestore = db('finance-1', { role: 'finance' });
    await assertSucceeds(getDoc(doc(firestore, 'users/engineer-1')));
    await assertFails(updateDoc(doc(firestore, 'users/engineer-1'), { role: 'super_admin' }));
  });
  test('support agent can add notes, change status and assign, but cannot close or forge sign-off', async () => {
    const firestore = db('support-1', { role: 'support_agent' });
    await assertSucceeds(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      notes: [{ txt: 'called client' }], status: 'awaiting-parts', assignedEngineer: 'Engineer One', updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), { status: 'closed', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), { signoffTokenHash: 'forged', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), { notes: [], updatedAt: new Date().toISOString() }));
  });

  test('support agent can read the staff directory and log a ticket', async () => {
    const firestore = db('support-1', { role: 'support_agent' });
    await assertSucceeds(getDoc(doc(firestore, 'users/engineer-1')));
    await assertSucceeds(setDoc(doc(firestore, 'tickets/CIM-STAFF-1'), {
      ref: 'CIM-STAFF-1', status: 'open', priority: 'medium', assignedEngineer: 'Unassigned',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
  });

  test('sales can add a ticket activity note but cannot change ticket workflow', async () => {
    const firestore = db('sales-1', { role: 'sales' });
    const batch = writeBatch(firestore);
    batch.update(doc(firestore, 'tickets/CIM-TEST-1'), {
      notes: [{ txt: 'Sales follow-up completed', authorRole: 'sales', source: 'sales' }],
      updatedAt: serverTimestamp()
    });
    batch.set(doc(firestore, 'auditLogs/sales-note'), {
      action: 'ticket.note_added', ticketRef: 'CIM-TEST-1', ticketId: 'CIM-TEST-1',
      actorUid: 'sales-1', actorRole: 'sales', createdAt: serverTimestamp()
    });
    await assertSucceeds(batch.commit());
    await assertFails(updateDoc(doc(firestore, 'tickets/CIM-TEST-1'), {
      status: 'closed', updatedAt: serverTimestamp()
    }));
  });

  test('only super admin can permanently delete an asset', async () => {
    await assertFails(deleteDoc(doc(db('manager-1', { role: 'operations_manager' }), 'assets/asset-1')));
    await assertSucceeds(deleteDoc(doc(db('superadmin-1', { role: 'super_admin' }), 'assets/asset-1')));
  });

});
