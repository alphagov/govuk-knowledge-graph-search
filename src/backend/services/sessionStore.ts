import { RedisStore } from 'connect-redis'
import { createClient, type RedisClientType } from 'redis'

import config from '../config'
import { REDIS_PREFIX } from '../constants/environments'
import { SignonProfileData } from '../constants/types'
import { makeSessionKey, makeSessionSetKey } from '../utils/auth'
import log from '../utils/logging'
import escapeHtml from 'escape-html'

export class SessionNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SessionNotFound'
  }
}

export class SessionStore {
  private readonly _redis: RedisClientType
  private readonly _sessionStore: RedisStore
  private readonly _redisConnection: Promise<void>

  constructor() {
    this._redis = this.createRedisInstance()
    this._redisConnection = this.connectToRedis()
    this._sessionStore = this.createSessionStore()
  }

  private createRedisInstance(): RedisClientType {
    const redis = createClient({
      socket: {
        host: config.redisHost,
        port: config.redisPort,
      },
    })

    redis.on('error', (error: Error) => {
      log.error('Redis Error')
      log.error(error)
    })

    redis.on('end', () => {
      log.warn('shutting down service due to lost Redis connection')
    })

    return redis
  }

  private async connectToRedis(): Promise<void> {
    try {
      await this._redis.connect()
      log.debug('Connected to Redis')
    } catch (error) {
      log.error('ERROR - could not connect to Redis')
      log.error(error)
      throw error
    }
  }

  private createSessionStore(): RedisStore {
    return new RedisStore({
      client: this._redis,
      prefix: REDIS_PREFIX.SESSION,
    })
  }

  private async ensureRedisConnection(): Promise<void> {
    await this._redisConnection
  }

  public getStore(): RedisStore {
    return this._sessionStore
  }

  public getRedisInstance(): RedisClientType {
    return this._redis
  }

  public async addSessionToUserSet(
    userId: string,
    sessionId: string
  ): Promise<void> {
    await this.ensureRedisConnection()

    const key = makeSessionSetKey(userId)

    try {
      await this._redis.sAdd(key, sessionId)
    } catch (error) {
      log.error(
        `ERROR - could not append session ${sessionId} to user ${escapeHtml(
          userId
        )}`
      )
      throw error
    }

    log.debug(`Session ${sessionId} appended to user ${escapeHtml(userId)}`)
  }

  public async destroySession(sessionId: string): Promise<void> {
    await this.ensureRedisConnection()

    try {
      // RedisStore adds the session prefix to the session ID automatically.
      await this._sessionStore.destroy(sessionId)
    } catch (error) {
      log.error(`ERROR - could not destroy session ${sessionId}`)
      throw error
    }

    log.debug(`Session destroyed: ${sessionId}`)
  }

  public async destroySessionsForUserId(userId: string): Promise<void> {
    await this.ensureRedisConnection()

    log.debug(`Destroying sessions for user ${escapeHtml(userId)}`)

    const key = makeSessionSetKey(userId)
    let count = 0

    try {
      let sessionId: string | null

      while ((sessionId = await this._redis.sPop(key)) !== null) {
        await this.destroySession(sessionId)
        count++
      }
    } catch (error) {
      log.error(
        `ERROR - could not destroy sessions for user ${escapeHtml(userId)}`
      )
      throw error
    }

    log.debug(`${count} sessions destroyed for user ${escapeHtml(userId)}`)
  }

  public async updateSessionPermissions(
    sessionId: string,
    newPermissions: SignonProfileData['user']['permissions']
  ): Promise<void> {
    await this.ensureRedisConnection()

    const sessionKey = makeSessionKey(sessionId)
    const sessionJSON = await this._redis.get(sessionKey)

    if (!sessionJSON) {
      log.error(
        `Unexpected: no session for session ID ${sessionId} in updateSessionPermissions`
      )
      return
    }

    const sessionObj = JSON.parse(sessionJSON)
    const newSessionObj = { ...sessionObj }

    newSessionObj.passport.user.profileData.user.permissions = newPermissions

    log.debug({ newSessionObj }, 'Updating session permissions with new object')

    await this._redis.set(sessionKey, JSON.stringify(newSessionObj))
  }

  public async updatePermissionsForUser(
    userId: string,
    profile: SignonProfileData
  ): Promise<void> {
    await this.ensureRedisConnection()

    log.debug('Updating permissions for user')

    const newPermissions = profile.user.permissions
    const key = makeSessionSetKey(userId)
    let currentSessionId = ''

    try {
      const sessionIDs = await this._redis.sMembers(key)

      log.debug({ sessionIDs, key })

      for (const sessionId of sessionIDs) {
        currentSessionId = sessionId

        log.debug(
          { newPermissions },
          `Updating permissions for session ${sessionId}`
        )

        await this.updateSessionPermissions(sessionId, newPermissions)
      }
    } catch (error) {
      log.error(
        { userId, newPermissions, currentSessionId },
        'ERROR updating sessions permissions'
      )
      throw error
    }
  }
}

const sessionStore = config.authEnabled ? new SessionStore() : null

export default sessionStore
