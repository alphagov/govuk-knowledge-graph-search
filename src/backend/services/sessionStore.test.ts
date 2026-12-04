import { expect } from '@jest/globals'

import { SessionStore } from './sessionStore'
import { SignonProfileData } from '../constants/types'

jest.mock('../config', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual('../config').default,
    authEnabled: true,
  },
}))

jest.mock('redis', () => ({
  __esModule: true,
  createClient: jest.fn(() => ({
    on: jest.fn(),
    connect: jest.fn().mockResolvedValue(undefined),
  })),
}))

let get: jest.Mock
let set: jest.Mock
let sAdd: jest.Mock
let sPop: jest.Mock
let destroy: jest.Mock
let sMembers: jest.Mock
let connect: jest.Mock

beforeAll(() => {
  get = jest.fn()
  set = jest.fn()
  sAdd = jest.fn()
  sPop = jest.fn()
  destroy = jest.fn()
  sMembers = jest.fn()
  connect = jest.fn().mockResolvedValue(undefined)
  ;(
    jest.spyOn(
      SessionStore.prototype as any,
      'createRedisInstance'
    ) as jest.Mock
  ).mockImplementation(() => ({
    sAdd,
    sPop,
    get,
    set,
    sMembers,
    connect,
  }))
  ;(
    jest.spyOn(SessionStore.prototype as any, 'createSessionStore') as jest.Mock
  ).mockImplementation(() => ({
    destroy,
  }))
})

beforeEach(() => {
  jest.clearAllMocks()
})

describe('[Class]: SessionStore]', () => {
  it('[Method] destroySession calls destroy on sessionStore', async () => {
    const sessionStore = new SessionStore()

    await sessionStore.destroySession('testId')

    expect(sessionStore.getStore().destroy).toHaveBeenCalledWith('testId')
  })

  it('[Method] destroySessionsForUserId', async () => {
    const sessionStore = new SessionStore()

    sPop
      .mockResolvedValueOnce('id1')
      .mockResolvedValueOnce('id2')
      .mockResolvedValueOnce(null)

    await sessionStore.destroySessionsForUserId('userTestId')

    expect(sPop).toHaveBeenNthCalledWith(1, 'UserSessionsSet__userTestId')
    expect(sPop).toHaveBeenNthCalledWith(2, 'UserSessionsSet__userTestId')
    expect(sPop).toHaveBeenCalledTimes(3)

    expect(destroy).toHaveBeenCalledWith('id1')
    expect(destroy).toHaveBeenCalledWith('id2')
    expect(destroy).toHaveBeenCalledTimes(2)
  })

  it('[Method] updateSessionPermissions', async () => {
    const sessionStore = new SessionStore()

    const oldSessionObject = {
      passport: {
        user: {
          profileData: {
            user: {
              permissions: {
                govSearch: ['permission1'],
              },
            },
          },
        },
      },
    }

    const expectedSessionKey = 'Session__testId'

    const expectedNewSessionObject = {
      passport: {
        user: {
          profileData: {
            user: {
              permissions: {
                govSearch: ['newPermission'],
              },
            },
          },
        },
      },
    }

    get.mockResolvedValueOnce(JSON.stringify(oldSessionObject))

    await sessionStore.updateSessionPermissions('testId', {
      govSearch: ['newPermission'],
    })

    expect(get).toHaveBeenCalledWith(expectedSessionKey)

    expect(set).toHaveBeenCalledWith(
      expectedSessionKey,
      JSON.stringify(expectedNewSessionObject)
    )
  })

  it('[Method] updatePermissionsForUser', async () => {
    const sessionStore = new SessionStore()

    jest.spyOn(sessionStore, 'updateSessionPermissions')

    const userId = 'testId'

    const profile = {
      user: {
        permissions: {
          govSearch: ['newPermission'],
        },
      },
    }

    sMembers.mockResolvedValueOnce(['session1', 'session2'])

    await sessionStore.updatePermissionsForUser(
      userId,
      profile as unknown as SignonProfileData
    )

    expect(sMembers).toHaveBeenCalledWith(`UserSessionsSet__${userId}`)

    expect(sessionStore.updateSessionPermissions).toHaveBeenNthCalledWith(
      1,
      'session1',
      profile.user.permissions
    )

    expect(sessionStore.updateSessionPermissions).toHaveBeenNthCalledWith(
      2,
      'session2',
      profile.user.permissions
    )
  })
})
